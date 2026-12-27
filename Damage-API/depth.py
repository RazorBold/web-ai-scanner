"""Rough dent depth from one photo, until there is a LiDAR sensor.

A dent tilts the steel, and tilted steel looks lighter or darker than the wall around it. The stronger
that shading and the wider the dent, the deeper it is likely to be. This is an estimate, not a
measurement: shadows, stains and paint edges also change the shading.
"""
import cv2
import numpy as np

MAX_RELIEF = 0.25   # deepest shape believed: a quarter of the dent's short side


def dent_relief(image, box, shading_gain=3.0):
    """Estimated depth as a share of the dent's short side, 0 to 0.25.

    shading_gain: tilt of the steel per unit of shading. PLACEHOLDER, see config.yaml.
    """
    h, w = image.shape[:2]
    x1, y1 = max(round(box[0]), 0), max(round(box[1]), 0)
    x2, y2 = min(round(box[2]), w), min(round(box[3]), h)
    if x2 - x1 < 6 or y2 - y1 < 6:
        return 0.0
    dent = image[y1:y2, x1:x2]
    scale = 48 / min(x2 - x1, y2 - y1)          # same detail for every photo size
    if scale < 1:
        dent = cv2.resize(dent, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    hue, sat, val = cv2.split(cv2.cvtColor(dent, cv2.COLOR_BGR2HSV))
    steel = val >= 12                           # black = gap left by photo stitching
    if steel.sum() < 20:
        return 0.0
    middle = np.median(val[steel])
    steel &= ~(((hue <= 22) | (hue >= 170)) & (sat >= 60))      # rust colour is not shape
    steel &= ~((val > 1.6 * middle) & (val > 200)) & (val > 0.3 * middle)   # nor are white letters and gaps
    steel = cv2.erode(steel.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0   # and not their edges
    light = cv2.GaussianBlur(val, (0, 0), 1.2).astype(np.float32) + 1
    # The corrugation runs top to bottom, so within one column only a dent changes the light.
    light[~steel] = np.nan
    light = light[:, steel.sum(0) >= 5]
    if np.isfinite(light).sum() < 20:
        return 0.0
    shade = light / np.nanmedian(light, axis=0) - 1
    shade = shade[np.isfinite(shade)]
    contrast = (np.percentile(shade, 90) - np.percentile(shade, 10)) / 2
    return round(float(min(contrast * shading_gain / 2, MAX_RELIEF)), 3)   # deepest point is half the width in
