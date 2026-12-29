import type { ContainerSide } from '@/types/cdd';

/*
 * Letak dan ukuran di permukaan kontainer, dari empat sudutnya di foto.
 * Rumusnya HARUS sama dengan backend/app/core/surface.py.
 */

export type Point = [number, number];
/** Sudut dalam % foto: kiri atas, kanan atas, kanan bawah, kiri bawah. */
export type Corners = Point[];
type Box = { x: number; y: number; w: number; h: number };

/** Ukuran luar dalam cm menurut kode ISO 6346. Kode yang tidak dikenal dianggap 40 kaki standar. */
const LENGTH_CM: Record<string, number> = { '1': 299.1, '2': 605.8, '3': 912.5, '4': 1219.2, L: 1371.6, M: 1463 };
const HEIGHT_CM: Record<string, number> = { '0': 243.8, '2': 259.1, '4': 274.3, '5': 289.6, '8': 129.5 };
const WIDTH_CM = 243.8;

export function sideSizeCm(side: ContainerSide, isoCode: string): [number, number] {
  const code = isoCode.trim().toUpperCase();
  const length = LENGTH_CM[code.charAt(0)] ?? 1219.2;
  const height = HEIGHT_CM[code.charAt(1)] ?? 259.1;
  return side === 'TOP' ? [length, WIDTH_CM] : side === 'REAR' ? [WIDTH_CM, height] : [length, height];
}

/** Sudutnya urut, tidak bersilangan, dan tidak terlalu kecil. Syaratnya sama dengan Region di damage-ocr. */
export function validCorners(corners: Corners): boolean {
  if (corners.length !== 4 || corners.some((p) => p.some((v) => !(v >= 0 && v <= 100)))) return false;
  const next = (i: number) => corners[(i + 1) % 4];
  const bends = corners.every(([x, y], i) => {
    const [a, b] = [next(i), next(i + 1)];
    return (a[0] - x) * (b[1] - a[1]) - (a[1] - y) * (b[0] - a[0]) > 1;
  });
  const long = corners.every(([x, y], i) => Math.hypot(next(i)[0] - x, next(i)[1] - y) >= 3);
  return bends && long && corners[0][0] < corners[1][0] && corners[0][1] < corners[3][1];
}

/**
 * Sudut yang ditemukan AI, atau undefined kalau belum bisa dipercaya: modelnya hanya mengenal dinding kiri dan
 * kanan (di foto atap yang ditandai malah dinding samping), pintu belakang hanya ditebak dari letak nomornya, dan kontainer yang terpotong tepi foto tidak terlihat seluruh panjangnya.
 */
export function cornersFromAi(
  region: { source: string; corners: Point[] } | undefined,
  side: ContainerSide,
  width: number,
  height: number,
): Corners | undefined {
  if (region?.source !== 'found' || (side !== 'LEFT' && side !== 'RIGHT')) return undefined;
  const inside = (v: number) => Math.round(Math.min(100, Math.max(0, v)) * 100) / 100;
  const corners = region.corners.map(([x, y]): Point => [inside((x / width) * 100), inside((y / height) * 100)]);
  const xs = corners.map((p) => p[0]);
  return validCorners(corners) && Math.min(...xs) > 0.5 && Math.max(...xs) < 99.5 ? corners : undefined;
}

/** Titik di foto menjadi letak di permukaan kontainer, 0..1 dari kiri atas. */
function toSurface([a, b, c, d]: Corners, [x, y]: Point): Point {
  const [dx1, dy1, dx2, dy2] = [b[0] - c[0], b[1] - c[1], d[0] - c[0], d[1] - c[1]];
  const [sx, sy] = [a[0] - b[0] + c[0] - d[0], a[1] - b[1] + c[1] - d[1]];
  const all = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / all;
  const h = (dx1 * sy - sx * dy1) / all;
  const [m1, m2] = [b[0] - a[0] + g * b[0] - g * x, d[0] - a[0] + h * d[0] - h * x];
  const [m3, m4] = [b[1] - a[1] + g * b[1] - g * y, d[1] - a[1] + h * d[1] - h * y];
  const det = m1 * m4 - m2 * m3;
  return [((x - a[0]) * m4 - m2 * (y - a[1])) / det, (m1 * (y - a[1]) - m3 * (x - a[0])) / det];
}

/** Titik tengah kotak di permukaan kontainer, dalam %. */
export function centerOnSurface(box: Box, corners: Corners): Point {
  const [u, v] = toSurface(corners, [box.x + box.w / 2, box.y + box.h / 2]);
  return [u * 100, v * 100];
}

/** Ukuran nyata kotak dalam cm, atau null kalau kotaknya di luar kontainer. */
export function sizeOnSurface(box: Box, corners: Corners, side: ContainerSide, isoCode: string) {
  const [length, height] = sideSizeCm(side, isoCode);
  const inside = (v: number) => Math.min(1, Math.max(0, v));
  const edges: Point[] = [[box.x, box.y], [box.x + box.w, box.y], [box.x + box.w, box.y + box.h], [box.x, box.y + box.h]];
  const p = edges.map((e) => toSurface(corners, e)).map(([u, v]): Point => [inside(u) * length, inside(v) * height]);
  const areaCm2 = Math.abs(p.reduce((sum, [x, y], i) => sum + x * p[(i + 1) % 4][1] - p[(i + 1) % 4][0] * y, 0)) / 2;
  if (!(areaCm2 >= 0.05)) return null;
  const [xs, ys] = [p.map((q) => q[0]), p.map((q) => q[1])];
  return { areaCm2, width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}
