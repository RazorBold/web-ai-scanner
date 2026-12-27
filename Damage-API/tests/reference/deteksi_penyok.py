"""Deteksi dan hitung penyok kontainer (v3): gabungan 3 model + filter area dinding.

Pakai:  python deteksi_penyok.py <foto atau folder> [--conf 0.24] [--out hasil]
Butuh:  pip install ultralytics   (GPU dipakai otomatis kalau ada)
Hasil:  gambar bertanda, jumlah_penyok.csv (per foto), dan kotak.csv (per penyok)
"""
import argparse
import csv
from pathlib import Path

import cv2
import numpy as np
import torch
from ultralytics import YOLO

HERE = Path(__file__).resolve().parent
DEV = 0 if torch.cuda.is_available() else "cpu"
TILE, OVERLAP, IMGSZ, WALL_PAD, LOW = 640, 160, 1024, 0.02, 0.02
EXT = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}


def overlap(a, b):
    """IoU dan bagian kotak kecil yang tertutup, untuk tiap pasangan."""
    a, b = np.asarray(a, float).reshape(-1, 4), np.asarray(b, float).reshape(-1, 4)
    i = np.clip(np.minimum(a[:, None, 2:], b[None, :, 2:]) - np.maximum(a[:, None, :2], b[None, :, :2]), 0, None).prod(2)
    sa, sb = (a[:, 2:] - a[:, :2]).prod(1)[:, None], (b[:, 2:] - b[:, :2]).prod(1)[None]
    return i / np.maximum(sa + sb - i, 1e-9), i / np.maximum(np.minimum(sa, sb), 1e-9)


def merge(b, c):
    """Buang kotak yang menandai penyok yang sama."""
    keep = []
    for i in np.argsort(-c, kind="stable"):
        if keep:
            iou, ios = overlap(b[i], b[keep])
            if iou.max() > 0.5 or ios.max() > 0.85:
                continue
        keep.append(i)
    return b[keep], c[keep]


def starts(n):
    return [0] if n <= TILE else [*range(0, n - TILE, TILE - OVERLAP), n - TILE]


def predict_tiles(model, img):
    H, W = img.shape[:2]; B, C = [np.zeros((0, 4))], [np.zeros(0)]; lim = 0.9 * OVERLAP
    for y0 in starts(H):
        for x0 in starts(W):
            x1, y1 = min(x0 + TILE, W), min(y0 + TILE, H)
            r = model.predict(img[y0:y1, x0:x1], imgsz=IMGSZ, conf=LOW, max_det=300, device=DEV, verbose=False)[0].boxes
            b, c = r.xyxy.cpu().numpy().astype(float), r.conf.cpu().numpy().astype(float)
            w, h = b[:, 2] - b[:, 0], b[:, 3] - b[:, 1]
            cut = (((b[:, 0] < 2) & (x0 > 0)) | ((b[:, 2] > x1 - x0 - 2) & (x1 < W))) & (w < lim)
            cut |= (((b[:, 1] < 2) & (y0 > 0)) | ((b[:, 3] > y1 - y0 - 2) & (y1 < H))) & (h < lim)
            B.append(b[~cut] + [x0, y0, x0, y0]); C.append(c[~cut])
    return merge(np.concatenate(B), np.concatenate(C))


def fuse(preds):
    """Skor akhir = rata-rata ketiga model; kotak yang hanya dilihat satu model otomatis turun."""
    b, c = np.concatenate([p[0] for p in preds]), np.concatenate([p[1] for p in preds])
    m = np.concatenate([np.full(len(p[1]), i) for i, p in enumerate(preds)])
    if not len(b):
        return b, c
    o = np.argsort(-c); b, c, m = b[o], c[o], m[o]
    iou = overlap(b, b)[0]; used = np.zeros(len(b), bool); B, C = [], []
    for i in range(len(b)):
        if used[i]:
            continue
        g = (iou[i] > 0.45) & ~used; g[i] = True; used |= g
        B.append(b[i]); C.append(sum(c[g & (m == j)].max(initial=0) for j in range(len(preds))) / len(preds))
    return merge(np.array(B), np.array(C))


def find_wall(model, img):
    """Segi empat dinding kontainer, atau None kalau tidak ditemukan."""
    H0, W0 = img.shape[:2]; W, H = 640, 260   # proporsi disamakan: kontainer 40 kaki terlalu tipis kalau hanya dikecilkan
    r = model.predict(cv2.resize(img, (W, H), interpolation=cv2.INTER_AREA), imgsz=320, conf=0.1, device=DEV, verbose=False, retina_masks=True)[0]
    if r.masks is None or not len(r.masks.data):
        return None
    k = r.masks.data[int(r.boxes.conf.argmax())].cpu().numpy() > 0.5
    if k.mean() < 0.2:
        return None
    col = k.sum(0); on = np.where(col > 0.5 * np.percentile(col[col > 0], 90))[0]; l, rr = on.min(), on.max()
    xs = np.arange(l, rr + 1); xs = xs[col[xs] > 0]; q = []
    for y in (k.argmax(0)[xs], H - 1 - k[::-1].argmax(0)[xs]):
        ok = np.ones(len(xs), bool)
        for _ in range(4):
            p = np.polyfit(xs[ok], y[ok], 1); e = np.abs(np.polyval(p, xs) - y); ok = e <= max(np.percentile(e, 70), 2)
        q.append(p)
    q = np.array([[l, np.polyval(q[0], l)], [rr, np.polyval(q[0], rr)], [rr, np.polyval(q[1], rr)], [l, np.polyval(q[1], l)]])
    return (q + np.sign(q - q.mean(0)) * WALL_PAD * H) * [W0 / W, H0 / H]


class DentDetector:
    def __init__(self, weights=HERE / "weights"):
        self.dent = [YOLO(str(p)) for p in sorted(Path(weights).glob("dent_*.pt"))]
        self.wall = YOLO(str(Path(weights) / "wall.pt"))
        assert self.dent, f"Bobot dent_*.pt tidak ada di {weights}"

    def __call__(self, img, conf=0.24):
        """Mengembalikan (kotak xyxy, skor, segi empat dinding atau None)."""
        b, c = fuse([predict_tiles(m, img) for m in self.dent]); q = find_wall(self.wall, img); keep = c >= conf
        if q is not None:
            poly = np.float32(q); mid = (b[:, :2] + b[:, 2:]) / 2
            keep &= np.array([cv2.pointPolygonTest(poly, (float(x), float(y)), False) >= 0 for x, y in mid], bool)
        return b[keep], c[keep], q


def draw(img, boxes, scores, wall):
    z = max(1.0, 2560 / max(img.shape[:2])); im = cv2.resize(img, None, fx=z, fy=z, interpolation=cv2.INTER_CUBIC) if z > 1 else img.copy()
    if wall is not None:
        cv2.polylines(im, [np.int32(wall * z)], True, (255, 255, 0), 1, cv2.LINE_AA)
    for n, (b, s) in enumerate(zip(boxes * z, scores), 1):
        p, q = tuple(int(v) for v in b[:2]), tuple(int(v) for v in b[2:]); cv2.rectangle(im, p, q, (0, 255, 0), 2, cv2.LINE_AA)
        cv2.putText(im, f"{n}: {s:.2f}", (p[0], max(p[1] - 5, 12)), 0, 0.5, (0, 0, 0), 3, cv2.LINE_AA)
        cv2.putText(im, f"{n}: {s:.2f}", (p[0], max(p[1] - 5, 12)), 0, 0.5, (0, 255, 0), 1, cv2.LINE_AA)
    bar = np.zeros((46, im.shape[1], 3), np.uint8)
    cv2.putText(bar, f"Jumlah penyok: {len(boxes)}" + ("" if wall is not None else "  |  PERINGATAN: dinding tidak ditemukan"), (12, 32), 0, 0.9, (255, 255, 255), 2, cv2.LINE_AA)
    return np.vstack([bar, im])


def main():
    a = argparse.ArgumentParser(description="Deteksi dan hitung penyok kontainer")
    a.add_argument("sumber"); a.add_argument("--out", default="hasil_penyok")
    a.add_argument("--conf", type=float, default=0.24, help="0.24 = ketat (bawaan), 0.15 = menangkap lebih banyak")
    a = a.parse_args(); src, out = Path(a.sumber), Path(a.out); out.mkdir(parents=True, exist_ok=True)
    files = [src] if src.is_file() else sorted(p for p in src.iterdir() if p.suffix.lower() in EXT)
    assert files, f"Tidak ada foto di {src}"
    det = DentDetector(); rows, boxes = [], []
    for p in files:
        img = cv2.imdecode(np.fromfile(str(p), np.uint8), cv2.IMREAD_COLOR)
        if img is None:
            print("Dilewati, tidak terbaca:", p.name); continue
        b, c, q = det(img, a.conf); rows.append([p.name, len(b), "ya" if q is not None else "tidak"])
        boxes += [[p.name, n, round(float(s), 3), *np.round(x, 1)] for n, (x, s) in enumerate(zip(b, c), 1)]
        cv2.imencode(".jpg", draw(img, b, c, q), [cv2.IMWRITE_JPEG_QUALITY, 93])[1].tofile(str(out / f"{p.stem}_penyok.jpg")); print(f"{p.name}: {len(b)} penyok")
    for name, head, data in [("jumlah_penyok.csv", ["foto", "jumlah_penyok", "dinding_ditemukan"], rows), ("kotak.csv", ["foto", "no", "skor", "x0", "y0", "x1", "y1"], boxes)]:
        with open(out / name, "w", newline="", encoding="utf-8-sig") as f:
            w = csv.writer(f); w.writerow(head); w.writerows(data)
    print("Selesai:", out.resolve())


if __name__ == "__main__":
    main()
