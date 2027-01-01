"""Length of scratches: distance along the middle of the shape the model drew, not the side of its box.

Same method as panjang_goresan.py in the training notebook. Slanted and curved scratches come out right,
and pieces in line with only a small gap between them count as one scratch.
"""
import cv2
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra

LINK_ANGLE = 30   # degrees two pieces may differ in direction and still be one scratch
STEPS = [(0, 1, 1.0), (1, 0, 1.0), (1, 1, 2 ** .5), (1, -1, 2 ** .5)]


def path_length(p):
    return float(np.linalg.norm(np.diff(p, axis=0), axis=1).sum()) if len(p) > 1 else 0.0


def _smooth(p, k):
    """Moving average; both ends stay where they are."""
    k = min(int(k) | 1, (len(p) - 1) | 1)
    if len(p) < 5 or k < 3:
        return p
    r = k // 2
    q = np.r_[2 * p[0] - p[r:0:-1], p, 2 * p[-1] - p[-2:-r - 2:-1]]
    c = np.cumsum(np.r_[np.zeros((1, 2)), q], 0)
    out = (c[k:] - c[:-k]) / k
    out[0], out[-1] = p[0], p[-1]
    return out


def centreline(mask):
    """(points x, y along the middle, width in pixels) of one connected shape."""
    m = np.pad(mask.astype(np.uint8), 1)
    dt = cv2.distanceTransform(m, cv2.DIST_L2, 5)
    ys, xs = np.nonzero(m)
    n = len(ys)
    idx = np.full(m.shape, -1)
    idx[ys, xs] = np.arange(n)
    if n < 3:
        return np.c_[xs, ys].astype(float) - .5, 1.0
    rows, cols, cost = [], [], []
    for dy, dx, c in STEPS:
        j = idx[ys + dy, xs + dx]
        ok = j >= 0
        rows.append(np.flatnonzero(ok))
        cols.append(j[ok])
        cost.append(np.full(ok.sum(), c))
    rows, cols, cost = map(np.concatenate, (rows, cols, cost))

    def graph(weight):
        return coo_matrix((weight, (rows, cols)), (n, n)).tocsr()

    def farthest(start):
        d = dijkstra(plain, False, start)
        return int(np.argmax(np.where(np.isfinite(d), d, -1)))

    plain = graph(cost)
    a = farthest(0)
    b = farthest(a)                                    # the two ends farthest from each other
    d = dt[ys, xs]
    middle = cost * (1 + 3 * (1 - np.minimum(d[rows], d[cols]) / d.max()))   # cheaper to stay in the middle
    _, prev = dijkstra(graph(middle), False, a, return_predecessors=True)
    path = [b]
    while path[-1] != a:
        path.append(prev[path[-1]])
    p = np.c_[xs[path], ys[path]].astype(float) - .5
    width = max(1.0, 2 * float(np.median(d[path])) - .5)
    return _smooth(p, max(7, 2 * width)), width


def _direction(p, at_end):
    """Direction pointing out of one end of a line."""
    q = p[::-1] if at_end else p
    v = q[0] - q[min(len(q) - 1, 15)]
    return v / (np.linalg.norm(v) + 1e-9)


def link(lines, gap):
    """Joins lines that continue each other. lines: [(points, width)] -> [(points, width, original numbers)]"""
    out = [(p, w, [i]) for i, (p, w) in enumerate(lines)]
    cos = np.cos(np.radians(LINK_ANGLE))
    while True:
        best = None
        for i in range(len(out)):
            for j in range(i + 1, len(out)):
                p, q = out[i][0], out[j][0]
                if (p.min(0) - gap > q.max(0)).any() or (q.min(0) - gap > p.max(0)).any():
                    continue
                for ei in (False, True):
                    for ej in (False, True):
                        v = q[-1 if ej else 0] - p[-1 if ei else 0]
                        d = np.linalg.norm(v)
                        u, t = _direction(p, ei), _direction(q, ej)
                        facing = d < 3 or (u @ v >= d * cos * .9 and -(t @ v) >= d * cos * .9)
                        if d <= gap and u @ t <= -cos and facing and (best is None or d < best[0]):
                            best = (d, i, j, ei, ej)
        if best is None:
            return out
        _, i, j, ei, ej = best
        (p, wp, a), (q, wq, b) = out[i], out[j]
        lp, lq = path_length(p), path_length(q)
        out[i] = (np.r_[p if ei else p[::-1], q[::-1] if ej else q], (wp * lp + wq * lq) / (lp + lq + 1e-9), a + b)
        del out[j]


def _trim(p, cut):
    """Shortens a line by cut / 2 at both ends: the thickness there is not part of the length."""
    at = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    lo, hi = cut / 2, at[-1] - cut / 2
    ends = [[np.interp(t, at, p[:, k]) for k in (0, 1)] for t in (lo, hi)]
    return np.r_[ends[:1], p[(at > lo) & (at < hi)], ends[1:]]


def measure(mask, gap, min_px):
    """Every scratch in a mask: [{line, length, width, box, labels}] in pixels, and the label image."""
    n, labels, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=8)
    lines, ids = [], []
    for k in range(1, n):
        x, y, w, h, px = stats[k]
        if px >= min_px:                               # smaller specks are noise
            p, width = centreline(labels[y:y + h, x:x + w] == k)
            lines.append((p + [x, y], width))
            ids.append(k)
    out = []
    for p, width, parts in link(lines, gap):
        own = [ids[i] for i in parts]
        b = stats[own]
        full = path_length(p)
        line = _trim(p, min(width, .65 * full))
        line = cv2.approxPolyDP(np.float32(line)[:, None], .5, False)[:, 0].astype(float)
        out.append({"line": line, "length": path_length(line), "width": width, "labels": own,
                    "box": [int(b[:, 0].min()), int(b[:, 1].min()),
                            int((b[:, 0] + b[:, 2]).max()), int((b[:, 1] + b[:, 3]).max())]})
    return out, labels
