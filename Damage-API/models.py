"""Loads every model in config.yaml and runs it on a photo."""
import threading
from pathlib import Path

import cv2
import numpy as np

from wall import rust_patches

MODEL_DIR = Path(__file__).resolve().parent / "models"


def tiles(h, w, size, overlap):
    if not size or (h <= size and w <= size):
        return [(0, 0, w, h)]
    step = max(1, int(size * (1 - overlap)))

    def starts(n):
        if n <= size:
            return [0]
        s = list(range(0, n - size + 1, step))
        if s[-1] + size < n:
            s.append(n - size)
        return s

    return [(x, y, min(x + size, w), min(y + size, h)) for y in starts(h) for x in starts(w)]


class DamageModel:
    def __init__(self, name, cfg):
        self.name, self.cfg = name, cfg
        self.status, self.error, self.net = "waiting", None, None
        self.lock = threading.Lock()   # a YOLO object is not safe to share between threads
        path = MODEL_DIR / cfg["weights"]
        if not path.exists():
            self.error = f"models/{cfg['weights']} not found"
            return
        try:
            from ultralytics import YOLO   # heavy; the billing rules work without it
            net = YOLO(str(path))
            if net.task != cfg["task"]:
                raise ValueError(f"weights are for '{net.task}', config says '{cfg['task']}'")
            wanted = {str(k).lower(): v for k, v in cfg["classes"].items()}
            self.types = {i: wanted[n.lower()] for i, n in net.names.items() if n.lower() in wanted}
            if not self.types:
                raise ValueError(f"no class matches config; the model has {list(net.names.values())}")
            self.net, self.status = net, "ready"
        except Exception as e:   # one broken model must not stop the others
            self.status, self.error = "error", str(e)

    def info(self):
        found = sorted(set(self.types.values())) if self.net else sorted(set(self.cfg["classes"].values()))
        return {"name": self.name, "status": self.status, "task": self.cfg["task"],
                "damage_types": found, "error": self.error}

    def run(self, photo):
        """Returns [(type, confidence, x1, y1, x2, y2, mask or None)] in pixels of the container area.

        The model sees objects at the size it was trained on: the same photo at a higher
        resolution gives a different rust %, so the shrunk photo is used and the result scaled back.
        """
        small, sx, sy = photo.at(self.cfg.get("train_height"))
        found = self._search(small, photo)
        if sx == sy == 1:
            return found
        out = []
        for kind, conf, x1, y1, x2, y2, mask in found:
            box = [x1 * sx, y1 * sy, x2 * sx, y2 * sy]
            if mask is not None:
                box = [round(float(v)) for v in box]
                size = (max(1, box[2] - box[0]), max(1, box[3] - box[1]))
                mask = cv2.resize(mask.astype(np.uint8), size, interpolation=cv2.INTER_NEAREST).astype(bool)
            out.append((kind, conf, *box, mask))
        return out

    def _search(self, image, photo):
        return self._run(image)

    def patches(self, photo):
        """Large rust patches found by colour (wall.py), or None when switched off or no wall is visible."""
        fill = self.cfg.get("colour_fill")
        quad = photo.wall() if fill else None
        return None if quad is None else rust_patches(photo.image, quad, fill)

    def _run(self, image):
        c, out = self.cfg, []
        h, w = image.shape[:2]
        for x0, y0, x1, y1 in tiles(h, w, c.get("tile"), c.get("tile_overlap", 0.25)):
            crop = np.ascontiguousarray(image[y0:y1, x0:x1])
            with self.lock:
                r = self.net.predict(crop, imgsz=c["imgsz"], conf=c["conf"], retina_masks=True,
                                     max_det=300, verbose=False)[0]
            if r.boxes is None or not len(r.boxes):
                continue
            masks = r.masks.data.cpu().numpy() > 0.5 if r.masks is not None else None
            for i, box in enumerate(r.boxes):
                kind = self.types.get(int(box.cls[0]))
                if kind is None:
                    continue
                bx = box.xyxy[0].tolist()
                mask = None
                if c["task"] == "segment":
                    if masks is None:
                        continue
                    m = masks[i]
                    if m.shape != crop.shape[:2]:
                        m = cv2.resize(m.astype(np.uint8), (x1 - x0, y1 - y0),
                                       interpolation=cv2.INTER_NEAREST).astype(bool)
                    ys, xs = np.nonzero(m)
                    if not len(ys):
                        continue
                    a, b, d, e = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
                    mask, bx = m[b:e, a:d], [a, b, d, e]
                out.append((kind, float(box.conf[0]), bx[0] + x0, bx[1] + y0, bx[2] + x0, bx[3] + y0, mask))
        return out if c["task"] == "segment" else self._drop_duplicates(out)

    @staticmethod
    def _drop_duplicates(found, limit=0.45):
        """The same object seen in two overlapping tiles counts once."""
        keep = []
        for d in sorted(found, key=lambda d: -d[1]):
            if all(d[0] != k[0] or iou(d[2:6], k[2:6]) <= limit for k in keep):
                keep.append(d)
        return keep


def iou(a, b):
    w = min(a[2], b[2]) - max(a[0], b[0])
    h = min(a[3], b[3]) - max(a[1], b[1])
    if w <= 0 or h <= 0:
        return 0.0
    both = w * h
    return both / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - both)
