"""One photo -> findings of every model, measured on the container side."""
import base64

import cv2
import numpy as np

from depth import dent_relief
from scratch import measure, path_length

LABEL = {"RUST": "Rust", "DENT": "Dent", "DEFORMATION": "Deformation", "HOLE": "Hole", "SCRATCH": "Scratch"}
COLOR = {"RUST": (212, 184, 20), "DENT": (27, 106, 242), "DEFORMATION": (27, 106, 242),
         "HOLE": (30, 48, 224), "SCRATCH": (21, 204, 250)}   # BGR, same as the web app
PATCH_CONFIDENCE = 0.1   # colour gives no score of its own
MIN_SPOT_PX = 30   # smaller rust specks count towards the %, but are not listed one by one


def panel_boxes(grid):
    """Panels as x1, y1, x2, y2 in 0..1 of the container side, row by row from the top left."""
    cols, rows = grid
    return [[c / cols, r / rows, (c + 1) / cols, (r + 1) / rows] for r in range(rows) for c in range(cols)]


def rust_coloured(image):
    """Pixels with an orange-brown rust colour; same limits as the training notebook."""
    hue, sat, val = cv2.split(cv2.cvtColor(image, cv2.COLOR_BGR2HSV))
    return ((hue <= 22) | (hue >= 170)) & (sat >= 60) & (val >= 40) & (val <= 235)


def _segment_findings(kind, found, region, offset, image, panels, check=None, extra=None):
    """Merge overlapping masks so no pixel counts twice, then measure each connected spot."""
    h, w = image.shape[:2]
    conf = np.zeros((h, w), np.float32)
    for _, c, x1, y1, _, _, m in found:
        x, y = int(x1) + offset[0], int(y1) + offset[1]
        part = conf[y:y + m.shape[0], x:x + m.shape[1]]
        np.maximum(part, m * np.float32(c), out=part)
    if region.source == "corners":          # the crop is a rectangle, the container side may be slanted
        inside = np.zeros((h, w), np.uint8)
        cv2.fillConvexPoly(inside, np.round(region.corners).astype(np.int32), 1)
        conf[inside == 0] = 0
        extra = extra & (inside > 0) if extra is not None else None
    n, labels, stats, _ = cv2.connectedComponentsWithStats((conf > 0).astype(np.uint8), connectivity=8)
    if check:
        colour = rust_coloured(image)
        # On a red or brown container the paint itself looks like rust, so colour proves nothing.
        if region.flatten(colour.astype(np.uint8)).mean() <= check["red_body"]:
            keep = np.bincount(labels.ravel(), colour.ravel(), n) >= check["min_share"] * stats[:, cv2.CC_STAT_AREA]
            labels = np.where(keep[labels], labels, 0)
    if extra is not None:                   # patches found by colour join the spots they touch
        conf = np.where(labels > 0, conf, 0)
        conf[extra & (conf == 0)] = PATCH_CONFIDENCE
        n, labels, stats, _ = cv2.connectedComponentsWithStats((conf > 0).astype(np.uint8), connectivity=8)
    flat = region.flatten(labels)
    share = np.bincount(flat.ravel(), minlength=n) / flat.size
    fh, fw = flat.shape
    pct = [float((flat[round(b * fh):round(d * fh), round(a * fw):round(c * fw)] > 0).mean() * 100)
           for a, b, c, d in panels]

    items = []
    for i in range(1, n):
        x, y, bw, bh, px = (int(v) for v in stats[i])
        if share[i] == 0 or px < MIN_SPOT_PX:
            continue
        spot = labels[y:y + bh, x:x + bw] == i
        lines, _ = cv2.findContours(spot.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        line = cv2.approxPolyDP(max(lines, key=cv2.contourArea), 1.0, True)[:, 0] + [x, y]
        items.append({"type": kind, "confidence": float(conf[y:y + bh, x:x + bw][spot].max()),
                      "box": [x, y, x + bw, y + bh], "share": float(share[i]), "polygon": line.tolist()})
    return items, pct


def _length_findings(kind, model, photo, size_cm):
    """Scratches: the shape is only used to measure how long each one is.

    Measured on the shrunk photo, so the gap and noise limits mean the same at every resolution.
    """
    cfg, region = model.cfg, photo.region
    small, sx, sy = photo.at(cfg.get("train_height"))
    conf = np.zeros(small.shape[:2], np.float32)
    for k, c, x1, y1, _, _, m in model._search(small, photo):
        if k == kind:
            part = conf[int(y1):int(y1) + m.shape[0], int(x1):int(x1) + m.shape[1]]
            np.maximum(part, m * np.float32(c), out=part)
    found, labels = measure(conf > 0, cfg["link_gap_px"], cfg["min_px"])
    side_px = cv2.contourArea(region.corners)
    items = []
    for f in found:
        line = f["line"] * [sx, sy] + [photo.x0, photo.y0]
        if not region.contains(*line[len(line) // 2]):
            continue
        flat = cv2.perspectiveTransform(line[None], region.matrix)[0] / [region.w, region.h]
        x1, y1, x2, y2 = f["box"]
        items.append({"type": kind, "confidence": float(conf[np.isin(labels, f["labels"])].max()),
                      "box": [x1 * sx + photo.x0, y1 * sy + photo.y0, x2 * sx + photo.x0, y2 * sy + photo.y0],
                      "share": f["length"] * f["width"] * sx * sy / side_px, "polygon": None,
                      "line": [[round(float(v), 1) for v in p] for p in line],
                      "length_cm": round(path_length(np.clip(flat, 0, 1) * size_cm), 1) if size_cm else None})
    return items


def analyse(photo, models, size_cm, grid, billing):
    panels = panel_boxes(grid)
    image, region, x0, y0 = photo.image, photo.region, photo.x0, photo.y0
    h, w = image.shape[:2]
    side_cm2 = size_cm[0] * size_cm[1] if size_cm else None
    area = lambda share: round(share * side_cm2, 1) if side_cm2 else None

    items, panel_pct = [], {}
    for model in models:
        if model.cfg.get("measure") == "length":
            for kind in sorted(set(model.types.values())):
                items += _length_findings(kind, model, photo, size_cm)
            continue
        found = model.run(photo)
        for kind in sorted(set(model.types.values())):
            mine = [f for f in found if f[0] == kind]
            if model.cfg["task"] == "segment":
                spots, panel_pct[kind] = _segment_findings(kind, mine, region, (x0, y0), image, panels,
                                                          model.cfg.get("colour_check"),
                                                          model.patches(photo) if "colour_fill" in model.cfg else None)
                items += spots
            else:
                for _, c, a, b, d, e, _ in mine:
                    box = [a + x0, b + y0, d + x0, e + y0]
                    if region.contains((box[0] + box[2]) / 2, (box[1] + box[3]) / 2):
                        items.append({"type": kind, "confidence": c, "box": box,
                                      "share": region.flat_box(*box)[1], "polygon": None,
                                      "relief": dent_relief(image, box, model.cfg.get("shading_gain", 3.0))
                                      if kind == "DENT" else None})

    detections = []
    for it in sorted(items, key=lambda i: -i["share"]):
        bx = [int(round(v)) for v in it["box"]]
        flat = region.flat_box(*it["box"])[0]
        relief = it.get("relief")
        short_cm = min((flat[2] - flat[0]) * size_cm[0], (flat[3] - flat[1]) * size_cm[1]) if size_cm else None
        detections.append({
            "class_name": it["type"].lower(), "defect_type": it["type"], "label": LABEL.get(it["type"], it["type"]),
            "confidence": round(it["confidence"], 4),
            "x1": max(bx[0], 0), "y1": max(bx[1], 0), "x2": min(bx[2], w), "y2": min(bx[3], h),
            "image_width": w, "image_height": h,
            "panel": min(int((flat[1] + flat[3]) / 2 * grid[1]), grid[1] - 1) * grid[0]
            + min(int((flat[0] + flat[2]) / 2 * grid[0]), grid[0] - 1) + 1,
            "area_cm2": area(it["share"]),
            # Dents only. relief = estimated depth as a share of the dent's short side.
            "relief": relief,
            "depth_mm": round(relief * short_cm * 10) if relief is not None and short_cm else None,
            # Scratches only: the line along the middle, in photo pixels, and its real length.
            "line": it.get("line"), "length_cm": it.get("length_cm"),
            "side_box": flat, "polygon": it["polygon"]})

    rows = []
    for i, box in enumerate(panels):
        damage = {}
        for kind, pct in panel_pct.items():
            limit = billing.get(kind, {}).get("threshold_pct")
            damage[kind] = {"pct": round(pct[i], 2), "area_cm2": area(pct[i] / 100 / len(panels)),
                            "threshold_pct": limit,
                            "over_threshold": pct[i] > limit if limit is not None else None}
        rows.append({"index": i + 1, "box": box, "area_cm2": area(1 / len(panels)), "damage": damage})

    summary = {}
    for kind in sorted({k for m in models for k in m.types.values()}):
        mine = [d for d in detections if d["defect_type"] == kind]
        pct = sum(panel_pct[kind]) / len(panels) if kind in panel_pct else None
        total = area(pct / 100) if pct is not None else (
            round(sum(d["area_cm2"] for d in mine), 1) if side_cm2 else None)
        summary[kind] = {"count": len(mine), "area_cm2": total,
                         "side_pct": round(pct, 2) if pct is not None else None}
        if size_cm and any(d["length_cm"] is not None for d in mine):
            summary[kind]["length_cm"] = round(sum(d["length_cm"] for d in mine), 1)
    return detections, rows, summary


def draw(image, detections, rows, region):
    out, fill = image.copy(), image.copy()
    t = max(2, round(max(image.shape[:2]) / 900))
    for d in detections:
        color = COLOR.get(d["defect_type"], (255, 255, 255))
        if d["line"]:
            cv2.polylines(out, [np.int32(d["line"])], False, color, t)
            cv2.polylines(fill, [np.int32(d["line"])], False, color, t)
        elif d["polygon"]:
            cv2.fillPoly(fill, [np.int32(d["polygon"])], color)
        else:
            cv2.rectangle(out, (d["x1"], d["y1"]), (d["x2"], d["y2"]), color, t)
            cv2.rectangle(fill, (d["x1"], d["y1"]), (d["x2"], d["y2"]), color, t)
    out = cv2.addWeighted(fill, 0.55, out, 0.45, 0)
    back = np.linalg.inv(region.matrix)
    for i, row in enumerate(rows):
        a, b, c, d = row["box"] * np.array([region.w, region.h, region.w, region.h])
        quad = np.int32(cv2.perspectiveTransform(
            np.float32([[[a, b], [c, b], [c, d], [a, d]]]), back)[0])
        over = any(v["over_threshold"] for v in row["damage"].values())
        cv2.polylines(out, [quad], True, (30, 48, 224) if over else (255, 255, 255), t)
        text = f"P{i + 1} " + " ".join(f"{k.lower()} {v['pct']:.1f}%" for k, v in row["damage"].items())
        at = (int(quad[0][0]) + 3 * t, int(quad[0][1]) + 16 * t)
        cv2.putText(out, text, at, cv2.FONT_HERSHEY_SIMPLEX, 0.4 * t, (0, 0, 0), 2 * t, cv2.LINE_AA)
        cv2.putText(out, text, at, cv2.FONT_HERSHEY_SIMPLEX, 0.4 * t, (255, 255, 255), max(1, t // 2), cv2.LINE_AA)
    ok, buf = cv2.imencode(".jpg", out, [cv2.IMWRITE_JPEG_QUALITY, 88])
    if not ok:
        raise RuntimeError("Could not encode the marked photo")
    return "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode()
