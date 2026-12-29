"""Letak dan ukuran di permukaan kontainer, dari empat sudutnya di foto. Rumusnya HARUS sama dengan src/lib/surface.ts."""
import math

# Ukuran luar dalam cm menurut kode ISO 6346. Kode yang tidak dikenal dianggap 40 kaki standar
LENGTH_CM = {"1": 299.1, "2": 605.8, "3": 912.5, "4": 1219.2, "L": 1371.6, "M": 1463.0}
HEIGHT_CM = {"0": 243.8, "2": 259.1, "4": 274.3, "5": 289.6, "8": 129.5}
WIDTH_CM = 243.8


def side_size_cm(side: str, iso_code: str | None) -> tuple[float, float]:
    code = (iso_code or "").strip().upper()
    length, height = LENGTH_CM.get(code[:1], 1219.2), HEIGHT_CM.get(code[1:2], 259.1)
    return {"TOP": (length, WIDTH_CM), "REAR": (WIDTH_CM, height)}.get(side, (length, height))


def valid_corners(corners: list) -> bool:
    """Sudutnya urut (kiri atas, kanan atas, kanan bawah, kiri bawah), tidak bersilangan, dan tidak terlalu kecil."""
    if len(corners) != 4 or any(not 0 <= v <= 100 for p in corners for v in p):
        return False
    for i, (x, y) in enumerate(corners):
        (ax, ay), (bx, by) = corners[(i + 1) % 4], corners[(i + 2) % 4]
        if (ax - x) * (by - ay) - (ay - y) * (bx - ax) <= 1 or math.hypot(ax - x, ay - y) < 3:
            return False
    return corners[0][0] < corners[1][0] and corners[0][1] < corners[3][1]


def corners_from_ai(region: dict | None, side: str, width: int, height: int) -> list | None:
    """None kalau belum bisa dipercaya: modelnya hanya mengenal dinding kiri dan kanan (di foto atap yang
    ditandai malah dinding samping), pintu belakang hanya ditebak dari letak nomornya, dan kontainer yang terpotong tepi foto tidak terlihat seluruh panjangnya."""
    if not region or region.get("source") != "found" or side not in ("LEFT", "RIGHT"):
        return None
    corners = [[round(min(100, max(0, v / full * 100)), 2) for v, full in zip(p, (width, height))]
               for p in region["corners"]]
    xs = [p[0] for p in corners]
    return corners if valid_corners(corners) and min(xs) > 0.5 and max(xs) < 99.5 else None


def to_surface(corners: list, x: float, y: float) -> tuple[float, float]:
    """Titik di foto menjadi letak di permukaan kontainer, 0..1 dari kiri atas."""
    a, b, c, d = corners
    dx1, dy1, dx2, dy2 = b[0] - c[0], b[1] - c[1], d[0] - c[0], d[1] - c[1]
    sx, sy = a[0] - b[0] + c[0] - d[0], a[1] - b[1] + c[1] - d[1]
    whole = dx1 * dy2 - dx2 * dy1
    g, h = (sx * dy2 - dx2 * sy) / whole, (dx1 * sy - sx * dy1) / whole
    m1, m2 = b[0] - a[0] + g * b[0] - g * x, d[0] - a[0] + h * d[0] - h * x
    m3, m4 = b[1] - a[1] + g * b[1] - g * y, d[1] - a[1] + h * d[1] - h * y
    det = m1 * m4 - m2 * m3
    return ((x - a[0]) * m4 - m2 * (y - a[1])) / det, (m1 * (y - a[1]) - m3 * (x - a[0])) / det


def area_on_surface(x: float, y: float, w: float, h: float, corners: list, side: str, iso_code: str | None) -> float | None:
    """Luas nyata kotak dalam cm², atau None kalau kotaknya di luar kontainer."""
    length, height = side_size_cm(side, iso_code)
    p = [(min(1, max(0, u)) * length, min(1, max(0, v)) * height)
         for u, v in (to_surface(corners, *e) for e in ((x, y), (x + w, y), (x + w, y + h), (x, y + h)))]
    area = abs(sum(p[i][0] * p[(i + 1) % 4][1] - p[(i + 1) % 4][0] * p[i][1] for i in range(4))) / 2
    return math.floor(area * 10 + 0.5) / 10 if area >= 0.05 else None
