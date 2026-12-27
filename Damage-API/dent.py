"""Dent model v3: the same steps as Dent Model/dent_v3/deteksi_penyok.py.

1. The photo is cut into 640 px tiles, so small dents stay visible.
2. Three YOLO26 models look at every tile; a dent's score is the average of the three.
3. Boxes cut off by a tile edge are dropped: the overlapping tile next to it sees the whole dent.
4. Anything outside the container wall is ignored. The wall is found once per photo (prepare.py).
"""
import threading

import cv2
import numpy as np

from models import MODEL_DIR, DamageModel

LOW = 0.02        # each model keeps weak boxes; the averaged score decides


def overlap(a, b):
    """IoU, and how much of the smaller box is covered, for every pair."""
    a, b = np.asarray(a, float).reshape(-1, 4), np.asarray(b, float).reshape(-1, 4)
    i = np.clip(np.minimum(a[:, None, 2:], b[None, :, 2:]) - np.maximum(a[:, None, :2], b[None, :, :2]), 0, None).prod(2)
    sa, sb = (a[:, 2:] - a[:, :2]).prod(1)[:, None], (b[:, 2:] - b[:, :2]).prod(1)[None]
    return i / np.maximum(sa + sb - i, 1e-9), i / np.maximum(np.minimum(sa, sb), 1e-9)


def merge(b, c):
    """Drops boxes that mark the same dent."""
    keep = []
    for i in np.argsort(-c, kind="stable"):
        if keep:
            iou, ios = overlap(b[i], b[keep])
            if iou.max() > 0.5 or ios.max() > 0.85:
                continue
        keep.append(i)
    return b[keep], c[keep]


def fuse(preds):
    """Score = average of the models, so a box only one model sees drops by itself."""
    b, c = np.concatenate([p[0] for p in preds]), np.concatenate([p[1] for p in preds])
    m = np.concatenate([np.full(len(p[1]), i) for i, p in enumerate(preds)])
    if not len(b):
        return b, c
    o = np.argsort(-c)
    b, c, m = b[o], c[o], m[o]
    iou = overlap(b, b)[0]
    used, boxes, scores = np.zeros(len(b), bool), [], []
    for i in range(len(b)):
        if used[i]:
            continue
        g = (iou[i] > 0.45) & ~used
        g[i] = True
        used |= g
        boxes.append(b[i])
        scores.append(sum(c[g & (m == j)].max(initial=0) for j in range(len(preds))) / len(preds))
    return merge(np.array(boxes), np.array(scores))


class DentModel(DamageModel):
    def __init__(self, name, cfg):
        self.name, self.cfg = name, cfg
        self.status, self.error, self.net = "waiting", None, None
        self.lock = threading.Lock()
        self.types = {0: "DENT"}
        files = cfg["weights"]
        missing = [f for f in files if not (MODEL_DIR / f).exists()]
        if missing:
            self.error = "models/ is missing " + ", ".join(missing)
            return
        try:
            from ultralytics import YOLO
            self.net = [YOLO(str(MODEL_DIR / f)) for f in files]
            self.status = "ready"
        except Exception as e:   # one broken model must not stop the others
            self.net, self.status, self.error = None, "error", str(e)

    def _starts(self, n):
        size, gap = self.cfg["tile"], self.cfg["tile_overlap_px"]
        return [0] if n <= size else [*range(0, n - size, size - gap), n - size]

    def _tiles(self, net, img):
        size, lim = self.cfg["tile"], 0.9 * self.cfg["tile_overlap_px"]
        H, W = img.shape[:2]
        boxes, scores = [np.zeros((0, 4))], [np.zeros(0)]
        for y0 in self._starts(H):
            for x0 in self._starts(W):
                x1, y1 = min(x0 + size, W), min(y0 + size, H)
                r = net.predict(np.ascontiguousarray(img[y0:y1, x0:x1]), imgsz=self.cfg["imgsz"], conf=LOW,
                                max_det=300, verbose=False)[0].boxes
                b, c = r.xyxy.cpu().numpy().astype(float), r.conf.cpu().numpy().astype(float)
                w, h = b[:, 2] - b[:, 0], b[:, 3] - b[:, 1]
                cut = (((b[:, 0] < 2) & (x0 > 0)) | ((b[:, 2] > x1 - x0 - 2) & (x1 < W))) & (w < lim)
                cut |= (((b[:, 1] < 2) & (y0 > 0)) | ((b[:, 3] > y1 - y0 - 2) & (y1 < H))) & (h < lim)
                boxes.append(b[~cut] + [x0, y0, x0, y0])
                scores.append(c[~cut])
        return merge(np.concatenate(boxes), np.concatenate(scores))

    def _search(self, image, photo):
        wall = photo.wall()
        if wall is not None:    # from the whole photo to the shrunk container area
            h, w = photo.crop.shape[:2]
            wall = (np.asarray(wall) - [photo.x0, photo.y0]) * [image.shape[1] / w, image.shape[0] / h]
        return self._run(image, wall)

    def _run(self, image, wall=None):
        with self.lock:
            boxes, scores = fuse([self._tiles(net, image) for net in self.net])
        out = []
        for b, c in zip(boxes, scores):
            middle = (float((b[0] + b[2]) / 2), float((b[1] + b[3]) / 2))
            if c >= self.cfg["conf"] and (wall is None or cv2.pointPolygonTest(np.float32(wall), middle, False) >= 0):
                out.append(("DENT", float(c), *(float(v) for v in b), None))
        return out
