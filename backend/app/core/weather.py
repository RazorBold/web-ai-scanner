"""Setelan kamera yang dipakai AI: pengolahan gambar menurut cuaca, dan skala dari kalibrasi."""
import math
from typing import Literal

import cv2
import numpy as np

Conditions = Literal["DAYLIGHT", "GLARE", "RAIN", "NIGHT_IR"]
DEFAULT_VIEW = {"conditions": "DAYLIGHT", "scene_width_cm": None, "calibrated_width": None, "calibrated_height": None}


async def camera_view(pool, camera: str | None) -> dict:
    async with pool.connection() as conn:
        cursor = await conn.execute(
            """SELECT conditions, scene_width_cm::float8 AS scene_width_cm, calibrated_width, calibrated_height
            FROM camera_settings WHERE id = %s""", (camera,))
        return await cursor.fetchone() or DEFAULT_VIEW


def scale_for(view: dict, width: int | None, height: int | None) -> float | None:
    """Lebar nyata yang terlihat, atau None kalau belum dikalibrasi atau bentuk gambarnya sudah berubah."""
    if not view["scene_width_cm"] or not width or not height:
        return None
    same = math.isclose(width / height, view["calibrated_width"] / view["calibrated_height"], rel_tol=0.01)
    return view["scene_width_cm"] if same else None


def stretch(light: np.ndarray) -> np.ndarray:
    """Bagian paling gelap dan paling terang ditarik ke ujung, supaya tulisan lebih kontras."""
    low, high = np.percentile(light, (1, 99))
    return ((light.astype(np.float32) - low) / max(high - low, 1) * 255).clip(0, 255).astype(np.uint8)


def prepare(data: bytes, conditions: str) -> bytes:
    """Gambar untuk AI. Ukurannya tidak berubah, jadi letak kotaknya tetap cocok dengan foto asli."""
    if conditions == "DAYLIGHT":
        return data
    image = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        return data
    if conditions == "RAIN":  # butiran dan garis hujan tipis hilang, tulisan yang lebih tebal tetap
        image = cv2.medianBlur(image, 3)
    else:
        if conditions == "NIGHT_IR":  # bintik kamera malam dihaluskan dulu supaya tidak ikut diperjelas
            image = cv2.bilateralFilter(image, 7, 30, 5)
        lab = cv2.cvtColor(image, cv2.COLOR_BGR2LAB)
        lab[..., 0] = stretch(lab[..., 0])
        image = cv2.cvtColor(lab, cv2.COLOR_LAB2BGR)
    return cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, 92])[1].tobytes()
