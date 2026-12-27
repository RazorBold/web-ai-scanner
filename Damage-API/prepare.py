"""Gets a photo ready once; every model then works from the same result.

Done here, one time per photo: checking the photo's quality, correcting the light when it is far off,
cutting out the container, shrinking to the size the models were trained on, and finding the wall.
Steps only one model needs stay with that model (tiles, voting, colour of rust, ...).
"""
from functools import lru_cache
from threading import Lock

import cv2
import numpy as np

from wall import find_wall

_WALL_LOCK = Lock()     # a YOLO object is not safe to share between threads


@lru_cache
def load_wall_net(path):
    """The wall model, loaded once however many damage models ask for it."""
    from ultralytics import YOLO
    return YOLO(path)


def light_range(image):
    """Brightness of the dark and the light parts (10th and 90th percentile, 0-255), away from the edges."""
    h, w = image.shape[:2]
    light = cv2.cvtColor(image, cv2.COLOR_BGR2LAB)[int(.1 * h):max(int(.85 * h), 1), int(.05 * w):max(int(.95 * w), 1), 0]
    return tuple(float(v) for v in np.percentile(light, [10, 90]))


def fix_light(image, dark, light, cfg):
    """Stretches brightness back to the range of the training photos; colour strength follows."""
    lo, hi = np.clip(dark, *cfg["dark_parts"]), np.clip(light, *cfg["light_parts"])
    gain = min((hi - lo) / max(light - dark, 8), 4)
    v = np.arange(256, dtype=np.float32)
    colour = np.clip((v - 128) * min(gain, 2.5) + 128, 0, 255)
    table = np.stack([np.clip((v - dark) * gain + lo, 0, 255), colour, colour], -1).astype(np.uint8)[None]
    return cv2.cvtColor(cv2.LUT(cv2.cvtColor(image, cv2.COLOR_BGR2LAB), table), cv2.COLOR_LAB2BGR)


def sharpness(image):
    """Fine detail compared with overall contrast; does not depend on how bright the photo is."""
    light = cv2.cvtColor(image, cv2.COLOR_BGR2LAB)[..., 0]
    return float(cv2.Laplacian(light, cv2.CV_32F).std() / max(float(light.std()), 1))


class Photo:
    """One photo, prepared once. image = the whole photo, crop = the container area."""

    def __init__(self, image, region, cfg=None, wall_net=None):
        self.region, self.wall_net = region, wall_net
        self.problems = []      # reasons to take the photo again
        self.notes = []         # what was corrected
        self._sizes, self._wall = {}, None
        h, w = image.shape[:2]
        self.x0, self.y0, x1, y1 = region.bounds(w, h)
        self.area = (slice(self.y0, y1), slice(self.x0, x1))
        self.image, self.crop = image, image[self.area]
        self.quality = None
        if cfg:
            self._check(cfg)

    def _check(self, cfg):
        height = self.crop.shape[0]
        small = self.at(cfg["height"])[0]
        dark, light = light_range(small)
        sharp = sharpness(small)
        off = light < cfg["too_dark"] or dark > cfg["too_faded"]
        if off:
            self.image = fix_light(self.image, dark, light, cfg)
            self.crop = self.image[self.area]
            self._sizes.clear()
            self.notes.append("The photo was too dark, so it was brightened before the check."
                              if light < cfg["too_dark"] else
                              "The photo was washed out, so its contrast was restored before the check.")
        if light - dark < cfg["no_contrast"]:
            self.problems.append("Almost nothing can be seen in the photo. Take it again with more light.")
        if sharp < cfg["blurry"]:
            self.problems.append("The photo is blurry, so damage can be missed. Hold the camera still and take it again.")
        if height < cfg["min_height"]:
            self.problems.append(f"The container is only {height} pixels tall in the photo, so small damage can be "
                                 "missed. Move closer or use a higher resolution.")
        self.quality = {"dark_parts": round(dark), "light_parts": round(light), "sharpness": round(sharp, 2),
                        "container_height_px": height, "light_corrected": off}

    def at(self, height):
        """The container area at the height a model was trained on, and the scale back to photo pixels."""
        h, w = self.crop.shape[:2]
        if not height or h <= height * 1.15:
            return self.crop, 1.0, 1.0
        if height not in self._sizes:
            small = cv2.resize(self.crop, (max(1, round(w * height / h)), height), interpolation=cv2.INTER_AREA)
            self._sizes[height] = small, w / small.shape[1], h / height
        return self._sizes[height]

    def wall(self):
        """The container wall as 4 corners in the photo, or None when it is not found.
        Corners marked by a person always win."""
        if self.region.source == "corners":
            return self.region.corners
        if self._wall is None:
            quad = None
            if self.wall_net is not None:
                with _WALL_LOCK:
                    quad = find_wall(self.wall_net, self.image)
            self._wall = (quad,)
        return self._wall[0]
