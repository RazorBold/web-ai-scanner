"""Container size from the ISO code, and flattening the container in the photo."""
import cv2
import numpy as np

SIDES = ("LEFT", "RIGHT", "TOP", "REAR")
WIDTH_CM = 243.8
# ISO 6346 size code: first character = length, second = height.
LENGTH_CM = {"1": 299.1, "2": 605.8, "3": 912.5, "4": 1219.2, "L": 1371.6, "M": 1463.0}
HEIGHT_CM = {"0": 243.8, "2": 259.1, "4": 274.3, "5": 289.6, "8": 129.5}


def side_size_cm(iso_code: str, side: str) -> tuple[float, float]:
    """(horizontal, vertical) size in cm of one side of the container."""
    code = iso_code.strip().upper()
    if len(code) != 4 or code[0] not in LENGTH_CM or code[1] not in HEIGHT_CM:
        raise ValueError(f"Unknown ISO size/type code '{iso_code}' (expected e.g. 22G1, 45G1)")
    length, height = LENGTH_CM[code[0]], HEIGHT_CM[code[1]]
    return {"LEFT": (length, height), "RIGHT": (length, height),
            "TOP": (length, WIDTH_CM), "REAR": (WIDTH_CM, height)}[side]


class Region:
    """The container side in the photo, as 4 corners: top-left, top-right, bottom-right, bottom-left."""

    def __init__(self, width: int, height: int, corners=None):
        self.source = "corners" if corners is not None else "full_photo"
        if corners is None:
            corners = [[0, 0], [width, 0], [width, height], [0, height]]
        q = np.asarray(corners, np.float32)
        if q.shape != (4, 2) or not np.isfinite(q).all():
            raise ValueError("corners must be 4 [x, y] points")
        if (q < -1).any() or (q[:, 0] > width + 1).any() or (q[:, 1] > height + 1).any():
            raise ValueError("corners must lie inside the photo")
        edge = np.roll(q, -1, 0) - q
        turn = edge[:, 0] * np.roll(edge, -1, 0)[:, 1] - edge[:, 1] * np.roll(edge, -1, 0)[:, 0]
        top_left_first = q[0, 0] < q[1, 0] and q[0, 1] < q[3, 1]
        if not (turn > 0).all() or not top_left_first or cv2.contourArea(q) < 100:
            raise ValueError("corners must go top-left, top-right, bottom-right, bottom-left")
        self.corners = q
        n = np.linalg.norm(edge, axis=1)
        self.w, self.h = max(8, round(max(n[0], n[2]))), max(8, round(max(n[1], n[3])))
        self.matrix = cv2.getPerspectiveTransform(
            q, np.float32([[0, 0], [self.w, 0], [self.w, self.h], [0, self.h]]))

    def bounds(self, width, height):
        x0, y0 = np.floor(self.corners.min(0)).astype(int)
        x1, y1 = np.ceil(self.corners.max(0)).astype(int)
        return max(x0, 0), max(y0, 0), min(x1, width), min(y1, height)

    def flatten(self, labels: np.ndarray) -> np.ndarray:
        """Label image -> the same labels seen straight on, container only."""
        if self.source == "full_photo":
            return labels
        out = cv2.warpPerspective(labels.astype(np.float32), self.matrix, (self.w, self.h),
                                  flags=cv2.INTER_NEAREST)
        return out.astype(np.int32)

    def flat_box(self, x1, y1, x2, y2):
        """Photo box -> (box as 0..1 of the container side, share of the side it covers)."""
        pts = np.float32([[[x1, y1], [x2, y1], [x2, y2], [x1, y2]]])
        p = cv2.perspectiveTransform(pts, self.matrix)[0] / [self.w, self.h]
        p = np.clip(p, 0, 1).astype(np.float32)
        lo, hi = p.min(0), p.max(0)
        return [round(float(v), 5) for v in (*lo, *hi)], float(cv2.contourArea(p))

    def contains(self, x, y):
        return cv2.pointPolygonTest(self.corners, (float(x), float(y)), False) >= 0
