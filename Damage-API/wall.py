"""Finds the container wall in the photo, and large rust patches on it by colour."""
import cv2
import numpy as np

WALL_PAD = 0.02


def find_wall(net, img):
    """The container wall as 4 corners, or None when it is not found."""
    H0, W0 = img.shape[:2]
    W, H = 640, 260   # fixed shape: a 40 ft container would become too thin if only made smaller
    r = net.predict(cv2.resize(img, (W, H), interpolation=cv2.INTER_AREA), imgsz=320, conf=0.1,
                          verbose=False, retina_masks=True)[0]
    if r.masks is None or not len(r.masks.data):
        return None
    k = r.masks.data[int(r.boxes.conf.argmax())].cpu().numpy() > 0.5
    if k.mean() < 0.2:
        return None
    col = k.sum(0)
    on = np.where(col > 0.5 * np.percentile(col[col > 0], 90))[0]
    left, right = on.min(), on.max()
    xs = np.arange(left, right + 1)
    xs = xs[col[xs] > 0]
    q = []
    for y in (k.argmax(0)[xs], H - 1 - k[::-1].argmax(0)[xs]):   # straight top and bottom edge
        ok = np.ones(len(xs), bool)
        for _ in range(4):
            p = np.polyfit(xs[ok], y[ok], 1)
            e = np.abs(np.polyval(p, xs) - y)
            ok = e <= max(np.percentile(e, 70), 2)
        q.append(p)
    q = np.array([[left, np.polyval(q[0], left)], [right, np.polyval(q[0], right)],
                  [right, np.polyval(q[1], right)], [left, np.polyval(q[1], left)]])
    return (q + np.sign(q - q.mean(0)) * WALL_PAD * H) * [W0 / W, H0 / H]


def rust_patches(image, quad, cfg):
    """Pixels of large, strongly rust-coloured patches on the wall.

    The rust model marks separate spots well but often leaves out most of a big rusted area. Colour
    finds those, as long as it only looks at the wall: the bottom rail and the ground are brown too.
    """
    H0, W0 = image.shape[:2]
    scale = min(1.0, cfg["train_height"] / H0)
    img = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) if scale < 1 else image
    H, W = img.shape[:2]
    q = np.float32(quad) * scale
    at = lambda u, v: (q[0] * (1 - u) + q[1] * u) * (1 - v) + (q[3] * (1 - u) + q[2] * u) * v
    top, rail, side = cfg["skip_top"], 1 - cfg["skip_rail"], 0.02
    wall = np.zeros((H, W), np.uint8)
    cv2.fillPoly(wall, [np.round([at(side, top), at(1 - side, top), at(1 - side, rail), at(side, rail)]).astype(np.int32)], 1)
    wall = wall > 0
    nothing = np.zeros((H0, W0), bool)
    if not wall.any():
        return nothing
    hue, sat, val = cv2.split(cv2.cvtColor(img, cv2.COLOR_BGR2HSV))
    if (((hue <= 22) | (hue >= 170)) & (sat >= 60) & (val >= 40))[wall].mean() > cfg["red_body"]:
        return nothing                      # red or brown paint: colour proves nothing
    warm = ((hue <= 18) | (hue >= 174)) & (val >= 40) & (val <= 215) & wall
    k = np.ones((3, 3), np.uint8)
    patch = cv2.morphologyEx((warm & (sat >= cfg["edge_colour"])).astype(np.uint8), cv2.MORPH_CLOSE, k)
    patch = cv2.morphologyEx(patch, cv2.MORPH_OPEN, k)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(patch, connectivity=8)
    strong = np.bincount(labels.ravel(), (warm & (sat >= cfg["core_colour"])).ravel(), n)
    size = stats[:, cv2.CC_STAT_AREA]
    keep = (strong >= 0.25 * size) & (size >= cfg["min_size"] * H * W)
    keep[0] = False
    for i in np.flatnonzero(keep):          # orange warning stickers: brighter and purer than any rust
        p = labels == i
        if np.median(hue[p]) in range(13, 23) and np.median(sat[p]) >= 165 and np.median(val[p]) >= 145:
            keep[i] = False
    found = keep[labels]
    return found if scale == 1 else cv2.resize(found.astype(np.uint8), (W0, H0), interpolation=cv2.INTER_NEAREST) > 0
