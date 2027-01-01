import json
import time
from pathlib import Path

import cv2
import numpy as np
import yaml
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from billing import compare
from geometry import SIDES, Region, side_size_cm
from dent import DentModel
from models import MODEL_DIR, DamageModel
from pipeline import analyse, draw
from prepare import Photo, load_wall_net

MAX_BYTES = 25 * 1024 * 1024
CONFIG = yaml.safe_load((Path(__file__).resolve().parent / "config.yaml").read_text(encoding="utf-8"))
MODELS = [(DentModel if isinstance(cfg["weights"], list) else DamageModel)(name, cfg) for name, cfg in CONFIG["models"].items()]
for m in MODELS:
    print(f"[model] {m.name}: {m.status}" + (f" ({m.error})" if m.error else ""), flush=True)

WALL_FILE = MODEL_DIR / CONFIG["prepare"]["wall_weights"]
WALL = load_wall_net(str(WALL_FILE)) if WALL_FILE.exists() and any(m.status == "ready" for m in MODELS) else None
print(f"[model] wall: {'ready' if WALL else 'waiting, models/' + WALL_FILE.name + ' not found or no damage model ready'}", flush=True)

app = FastAPI(title="Container Damage API")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


@app.get("/health")
def health():
    ready = [m.name for m in MODELS if m.status == "ready"]
    return {"status": "ok" if ready else "no_model", "service": "Damage-API", "ready": ready}


@app.get("/models")
def list_models():
    return {"models": [m.info() for m in MODELS]}


@app.post("/detect")
def detect(
    file: UploadFile = File(...),
    side: str = Form("LEFT", description="LEFT, RIGHT, TOP or REAR"),
    iso_code: str = Form("", description="From the door OCR, e.g. 22G1. Without it there are no cm2 areas"),
    corners: str = Form("", description="Container corners in pixels, [[x,y],...]: top-left, top-right, bottom-right, bottom-left"),
    models: str = Form("", description="Comma-separated model names; empty = all that are ready"),
    include_image: bool = Form(True),
):
    start = time.time()
    side = side.strip().upper()
    if side not in SIDES:
        raise HTTPException(422, f"side must be one of {', '.join(SIDES)}")
    wanted = {n.strip().lower() for n in models.split(",") if n.strip()}
    unknown = wanted - {m.name for m in MODELS}
    if unknown:
        raise HTTPException(422, f"Unknown model: {', '.join(sorted(unknown))}")
    chosen = [m for m in MODELS if not wanted or m.name in wanted]
    ready = [m for m in chosen if m.status == "ready"]
    if not ready:
        raise HTTPException(503, "None of the requested models is ready, see /models")

    data = file.file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "Photo is larger than 25 MB")
    image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR) if data else None
    if image is None:
        raise HTTPException(400, "File is not a valid image")
    h, w = image.shape[:2]
    try:
        size = side_size_cm(iso_code, side) if iso_code.strip() else None
        region = Region(w, h, json.loads(corners) if corners.strip() else None)
    except (ValueError, TypeError) as e:
        raise HTTPException(422, str(e))

    photo = Photo(image, region, CONFIG["prepare"], WALL)      # once, for all models
    prepared_ms = round((time.time() - start) * 1000)
    warnings = [*photo.problems, *photo.notes]
    if WALL is None:
        warnings.append("The wall model is missing: large rust patches may be left out and dents outside the container counted.")
    if region.source == "full_photo":
        warnings.append("No corners given: the whole photo was treated as container. "
                        "Percentages and areas are only right if the container side fills the photo.")
    if size is None:
        warnings.append("No iso_code given: areas in cm2 are not available.")

    detections, panels, summary = analyse(photo, ready, size, CONFIG["panels"], CONFIG["billing"])
    return {
        # Same fields as the older Damage-OCR service, so existing clients keep working.
        "success": True, "model": "+".join(m.name for m in ready), "image_width": w, "image_height": h,
        "total_detections": len(detections), "detections": detections,
        "annotated_image": draw(image, detections, panels, region) if include_image else None,
        # New
        "photo": {"retake": photo.problems, "corrected": photo.notes, **photo.quality},
        "side": side, "iso_code": iso_code.strip().upper() or None,
        "side_area_cm2": round(size[0] * size[1], 1) if size else None,
        "region": {"source": region.source, "corners": region.corners.tolist()},
        "damage_types_checked": sorted({k for m in ready for k in m.types.values()}),
        "models_not_ready": [m.name for m in chosen if m.status != "ready"],
        "summary": summary, "panels": panels, "warnings": warnings,
        "prepare_ms": prepared_ms,
        "processing_ms": round((time.time() - start) * 1000),
    }


class PanelDamage(BaseModel):
    pct: float


class Panel(BaseModel):
    index: int
    area_cm2: float | None
    damage: dict[str, PanelDamage]


class Finding(BaseModel):
    defect_type: str
    panel: int
    area_cm2: float | None
    depth_mm: float | None = None
    length_cm: float | None = None
    side_box: tuple[float, float, float, float]


class SideScan(BaseModel):
    """A /detect response; fields not listed here are ignored."""
    side: str
    damage_types_checked: list[str]
    panels: list[Panel]
    detections: list[Finding]


class BillingRequest(BaseModel):
    exit: list[SideScan]
    entry: list[SideScan] = []
    rates: dict[str, float] = {}   # overrides per cm2, from the web app's Sync & rates page


@app.post("/billing")
def billing(req: BillingRequest):
    for name, scans in (("entry", req.entry), ("exit", req.exit)):
        if len({s.side for s in scans}) != len(scans):
            raise HTTPException(422, f"{name} has the same side twice")
    try:
        return compare(req.entry, req.exit, CONFIG, req.rates)
    except (ValueError, KeyError, StopIteration) as e:
        raise HTTPException(422, f"Scan data is incomplete: {e}")
