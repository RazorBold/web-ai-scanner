"""Ukuran dan keparahan dari kotak kerusakan. Rumusnya HARUS sama dengan src/lib/measure.ts."""
import math

from app.core.surface import area_on_surface

# Panjang luar kontainer dalam cm, dari huruf pertama kode ISO 6346
CONTAINER_LENGTH_CM = {"1": 299, "2": 606, "3": 912, "4": 1219, "L": 1372, "M": 1463}
DEFAULT_LIMITS = {"dentModerateCm2": 600, "dentMajorCm2": 2500, "rustModerateCm2": 800, "rustMajorCm2": 3000}


def area_cm2(w: float, h: float, width: int, height: int, iso_code: str | None,
             scene_width_cm: float | None = None, corners: list | None = None, side: str = "LEFT",
             x: float = 0, y: float = 0) -> float:
    """Dari kalibrasi kamera, lalu dari sudut kontainer. Tanpa keduanya, lebarnya diperkirakan."""
    area = area_on_surface(x, y, w, h, corners, side, iso_code) if corners and not scene_width_cm else None
    if area is not None:
        return area
    aspect = width / height
    scene = scene_width_cm or (CONTAINER_LENGTH_CM.get((iso_code or "")[:1], 1219) if aspect > 2 else 300)
    # Pembulatannya mengikuti Math.round di JavaScript
    return math.floor(w / 100 * scene * (h / 100) * (scene / aspect) * 10 + 0.5) / 10


def severity(kind: str, area: float, limits: dict) -> str:
    if kind == "RUST":
        low, high, names = limits["rustModerateCm2"], limits["rustMajorCm2"], ("SLIGHTLY", "MODERATE", "MAJOR")
    elif kind in ("DENT", "DEFORMATION"):
        low, high, names = limits["dentModerateCm2"], limits["dentMajorCm2"], ("MINOR", "MODERATE", "MAJOR")
    else:
        return "MINOR"
    return names[0] if area < low else names[1] if area <= high else names[2]
