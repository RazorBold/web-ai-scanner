import type { CameraCapture, ContainerSide, DefectItem, InspectionRecord, RateCard, RustScan } from '@/types/cdd';
import { SIDES, defectLabel, measurementPatch } from '@/lib/damage-review';
import { gradeDent } from '@/lib/dent';
import { lengthOfBox, roughSizeCm, sceneSizeCm } from '@/lib/measure';

/**
 * The Damage API finds rust, dents and, as a trial, holes and scratches. Rust is measured as a % of each of 2 x 2 panels. A panel over
 * the limit (the slider on Repair rates) becomes one finding covering its full area.
 */

type Point = [number, number];
type PanelBox = RustScan['panels'][number]['box'];

export const PANEL_NAME: Record<number, string> = { 1: 'top left', 2: 'top right', 3: 'bottom left', 4: 'bottom right' };

/** Sides cut into 4 panels and checked for rust. The rear end waits for its own method. */
export const PANEL_SIDES = ['LEFT', 'RIGHT', 'TOP'] as const;
export const hasPanels = (side: ContainerSide): side is (typeof PANEL_SIDES)[number] => side !== 'REAR';

/** L1-L4, R1-R4 or T1-T4; null for the rear end and for a finding without a panel. */
export function panelCode(side: ContainerSide, panel: number): string | null {
  return hasPanels(side) && panel >= 1 && panel <= 4 ? `${side[0]}${panel}` : null;
}

/** The panel code of a rust finding; other damage is not logged by panel. */
export const rustPanelCode = (d: DefectItem) => (d.type === 'RUST' ? panelCode(d.side, d.panelSection) : null);

/** The part of a /detect response used here. */
export interface DetectResult {
  /** What the service did to get the photo ready, and why it should be taken again (empty = good photo). */
  photo?: { retake: string[]; corrected: string[] };
  image_width: number;
  image_height: number;
  damage_types_checked: string[];
  region: { source: 'corners' | 'full_photo'; corners: Point[] };
  panels: { index: number; box?: PanelBox; damage: { RUST?: { pct: number } } }[];
  detections: {
    defect_type: string;
    confidence: number;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    polygon: Point[] | null;
    /** Dents only: estimated depth as a share of the dent's short side. */
    relief?: number | null;
    /** Scratches only: the line along the middle, in photo pixels. */
    line?: Point[] | null;
  }[];
}

const round = (v: number) => Math.round(v * 100) / 100;

/** Another damage service answers in another format; say so instead of failing on a missing field. */
function checked(r: DetectResult, type: 'RUST' | 'DENT' | 'HOLE' | 'SCRATCH') {
  if (!r.damage_types_checked) throw new Error('The damage service is not the rust and dent Damage-API');
  if (!r.damage_types_checked.includes(type)) throw new Error(`${{ RUST: 'Rust', DENT: 'Dent', HOLE: 'Hole', SCRATCH: 'Scratch' }[type]} model is not ready on the server`);
}

/** Keeps what the app shows and compares, with coordinates in % of the photo. */
export function toRustScan(r: DetectResult, limitPct: number): RustScan {
  checked(r, 'RUST');
  // An older service cuts 4 columns; its numbers would land on the wrong panels.
  if (r.panels.some((p) => !p.box)) throw new Error('Damage-API on the server is out of date (no 2 x 2 panels)');
  const pct = ([x, y]: Point): Point => [round((x / r.image_width) * 100), round((y / r.image_height) * 100)];
  return {
    wholePhoto: r.region.source === 'full_photo',
    corners: r.region.corners.map(pct),
    thresholdPct: limitPct,
    panels: r.panels.map((p) => ({
      index: p.index,
      box: p.box!,
      pct: p.damage.RUST?.pct ?? 0,
      over: (p.damage.RUST?.pct ?? 0) > limitPct,
    })),
    spots: r.detections.filter((d) => d.defect_type === 'RUST' && d.polygon).map((d) => d.polygon!.map(pct)),
  };
}

/** The dents, holes or scratches in a /detect response. Size and severity follow once the container size is known. */
export function toFindings(r: DetectResult, type: 'DENT' | 'HOLE' | 'SCRATCH', side: ContainerSide, inspectionId: string, scan?: RustScan): DefectItem[] {
  checked(r, type);
  const severity = type === 'HOLE' ? 'MAJOR' : 'MINOR'; // a hole always needs repair: water gets in
  const found = r.detections.filter((d) => d.defect_type === type);
  // Without the line there is only the box, and a scratch must not be priced by that.
  if (type === 'SCRATCH' && found.some((d) => !d.line)) throw new Error('Damage-API on the server is out of date (no scratch length)');
  return found.map((d, i): DefectItem => {
    const [x, y] = [(d.x1 / r.image_width) * 100, (d.y1 / r.image_height) * 100];
    const bbox = { x, y, w: (d.x2 / r.image_width) * 100 - x, h: (d.y2 / r.image_height) * 100 - y };
    return {
      id: `${inspectionId}-${side.toLowerCase()}-${type.toLowerCase()}-${i + 1}`,
      markerNumber: i + 1,
      type,
      label: defectLabel(type, severity),
      severity,
      side,
      panelSection: panelOf(bbox, scan),
      areaCm2: 0,
      depthRelief: type === 'DENT' ? (d.relief ?? 0) : undefined,
      confidence: d.confidence,
      line: d.line?.map(([px, py]): Point => [round((px / r.image_width) * 100), round((py / r.image_height) * 100)]),
      unconfirmed: type !== 'DENT',
      isNewDamage: false,
      bbox,
      hotspot: { cx: x + bbox.w / 2, cy: y + bbox.h / 2, r: Math.min(20, Math.max(2, Math.max(bbox.w, bbox.h) / 2)), intensity: d.confidence },
    };
  });
}

/** Outer container size in cm from the ISO 6346 size code, e.g. 22G1. Same table as the Damage API. */
const LENGTH_CM: Record<string, number> = { '1': 299.1, '2': 605.8, '3': 912.5, '4': 1219.2, L: 1371.6, M: 1463 };
const HEIGHT_CM: Record<string, number> = { '0': 243.8, '2': 259.1, '4': 274.3, '5': 289.6, '8': 129.5 };
const WIDTH_CM = 243.8;

/** Horizontal and vertical size in cm of one side, or null when the ISO code is unknown. */
export function sideSizeCm(isoCode: string, side: ContainerSide): [number, number] | null {
  const code = isoCode.trim().toUpperCase();
  const length = LENGTH_CM[code[0]];
  const height = HEIGHT_CM[code[1]];
  if (code.length !== 4 || !length || !height) return null;
  return side === 'TOP' ? [length, WIDTH_CM] : side === 'REAR' ? [WIDTH_CM, height] : [length, height];
}

/** Perspective terms that map the flat container side (0..1) onto its corners in the photo. */
function perspective([a, b, c, d]: Point[]) {
  const [dx1, dy1, dx2, dy2] = [b[0] - c[0], b[1] - c[1], d[0] - c[0], d[1] - c[1]];
  const [sx, sy] = [a[0] - b[0] + c[0] - d[0], a[1] - b[1] + c[1] - d[1]];
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det;
  const h = (dx1 * sy - sx * dy1) / det;
  return { g, h };
}

/** Turns a place on the flat container side (0..1) into a place on the photo (%). */
export function pointOnPhoto(corners: Point[]) {
  const [a, b, , d] = corners;
  const { g, h } = perspective(corners);
  return (u: number, v: number): Point => {
    const w = g * u + h * v + 1;
    return [
      ((b[0] - a[0] + g * b[0]) * u + (d[0] - a[0] + h * d[0]) * v + a[0]) / w,
      ((b[1] - a[1] + g * b[1]) * u + (d[1] - a[1] + h * d[1]) * v + a[1]) / w,
    ];
  };
}

/** Outline of one panel on the photo, following the container's perspective. */
export function panelQuad(corners: Point[], [u1, v1, u2, v2]: PanelBox): Point[] {
  const at = pointOnPhoto(corners);
  return [at(u1, v1), at(u2, v1), at(u2, v2), at(u1, v2)];
}

/** Rust outlines after a person's corrections. */
export const rustSpots = (scan: RustScan): Point[][] =>
  scan.edits ? [...scan.spots.filter((_, i) => !scan.edits!.removed.includes(i)), ...scan.edits.added] : scan.spots;

type Rect = DefectItem['bbox'];

/** Turns a place on the photo (%) into a place on the flat container side (0..1). */
function pointOnSide(corners: Point[]) {
  const [a, b, , d] = corners;
  const { g, h } = perspective(corners);
  return ([x, y]: Point): Point => {
    const [m1, m2] = [b[0] - a[0] + g * b[0] - g * x, d[0] - a[0] + h * d[0] - h * x];
    const [m3, m4] = [b[1] - a[1] + g * b[1] - g * y, d[1] - a[1] + h * d[1] - h * y];
    const det = m1 * m4 - m2 * m3;
    return [((x - a[0]) * m4 - m2 * (y - a[1])) / det, (m1 * (y - a[1]) - m3 * (x - a[0])) / det];
  };
}

/** The 4 corners of a photo box on the flat container side (0..1). */
const flatten = (box: Rect, corners: Point[]): Point[] =>
  ([[box.x, box.y], [box.x + box.w, box.y], [box.x + box.w, box.y + box.h], [box.x, box.y + box.h]] as Point[]).map(pointOnSide(corners));

/** A photo box as a box on the flat container side (0..1), so photos from different angles line up. */
function boxOnSide(box: Rect, corners: Point[]): Rect {
  const p = flatten(box, corners);
  const xs = p.map((q) => q[0]);
  const ys = p.map((q) => q[1]);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

function overlap(a: Rect, b: Rect) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / (a.w * a.h + b.w * b.h - w * h);
}

/** Panel 1-4 that holds the middle of a box drawn on the photo. */
export function panelOf(box: Rect, scan?: RustScan): number {
  const b = boxOnSide(box, scan?.corners ?? WHOLE_PHOTO);
  return (b.y + b.h / 2 >= 0.5 ? 2 : 0) + (b.x + b.w / 2 >= 0.5 ? 2 : 1);
}

/**
 * Real area and length of a box drawn on the photo, from the container size in the
 * ISO code, or the camera calibration when there is one. The rear end, or an unknown code, falls back to a rough guess.
 */
export function boxSizeCm(box: Rect, capture: CameraCapture, isoCode: string): { areaCm2: number; lengthCm: number; shortCm: number } {
  // A calibrated CCTV camera knows its real scale; the container rarely fills that picture exactly.
  const size = hasPanels(capture.side) && !capture.sceneWidthCm ? sideSizeCm(isoCode, capture.side) : null;
  if (!size) {
    const [w, h] = roughSizeCm(box, capture, isoCode);
    return { areaCm2: Math.round(w * h * 10) / 10, lengthCm: lengthOfBox(w, h), shortCm: Math.min(w, h) };
  }
  const inside = (v: number) => Math.min(1, Math.max(0, v));
  const p = flatten(box, capture.rustScan?.corners ?? WHOLE_PHOTO).map(([u, v]) => [inside(u) * size[0], inside(v) * size[1]]);
  const twice = p.reduce((sum, [x, y], i) => sum + x * p[(i + 1) % 4][1] - p[(i + 1) % 4][0] * y, 0);
  const xs = p.map((q) => q[0]);
  const ys = p.map((q) => q[1]);
  const [w, h] = [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
  return { areaCm2: Math.round(Math.abs(twice) * 5) / 10, lengthCm: lengthOfBox(w, h), shortCm: Math.min(w, h) };
}

/** Real length of a line on the photo, measured along the line itself. Same scale as boxSizeCm. */
export function lineLengthCm(line: Point[], capture: CameraCapture, isoCode: string): number {
  const size = hasPanels(capture.side) && !capture.sceneWidthCm ? sideSizeCm(isoCode, capture.side) : null;
  const scene = sceneSizeCm(capture, isoCode);
  const flat = pointOnSide(capture.rustScan?.corners ?? WHOLE_PHOTO);
  const inside = (v: number) => Math.min(1, Math.max(0, v));
  const p = line.map((q): Point => {
    if (!size) return [(q[0] / 100) * scene.width, (q[1] / 100) * scene.height];
    const [u, v] = flat(q);
    return [inside(u) * size[0], inside(v) * size[1]];
  });
  return Math.round(p.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - p[i][0], y - p[i][1]), 0) * 10) / 10;
}

/** Sets area, length and panel of every finding except whole rust panels, and grades dents and scratches. */
export function sizeDamage(insp: InspectionRecord, rateCard: RateCard): InspectionRecord {
  const captures = { ...insp.captures };
  for (const side of SIDES) {
    const capture = captures[side];
    if (!capture?.defects.length || !sideSizeCm(insp.isoCode, side)) continue;
    captures[side] = {
      ...capture,
      defects: capture.defects.map((d) => {
        if (d.rustPanel || !(d.bbox.w > 0 && d.bbox.h > 0)) return d;
        const size = boxSizeCm(d.bbox, capture, insp.isoCode);
        const sized = { ...gradeDent(d, size, rateCard.areaLimits), areaCm2: size.areaCm2, panelSection: panelOf(d.bbox, capture.rustScan) };
        const graded = d.line ? { ...sized, ...measurementPatch(sized, { lengthCm: lineLengthCm(d.line, capture, insp.isoCode) }, rateCard) } : sized;
        return { ...graded, label: findingLabel(graded) };
      }),
    };
  }
  return { ...insp, captures };
}

/** Numbers the findings 1, 2, 3... over the whole container, side by side. */
export function numberFindings(insp: InspectionRecord): InspectionRecord {
  let next = 0;
  const captures = { ...insp.captures };
  for (const side of SIDES) {
    captures[side] = { ...captures[side], defects: captures[side].defects.map((d) => ({ ...d, markerNumber: ++next })) };
  }
  return { ...insp, captures };
}

/** Same value as same_damage_iou in the Damage API's config.yaml. */
const SAME_DAMAGE_OVERLAP = 0.3;
const WHOLE_PHOTO: Point[] = [[0, 0], [100, 0], [100, 100], [0, 100]];

/** A scratch is so thin that its box never lines up exactly on two photos, so it is widened. Same as MIN_MATCH in billing.py. */
const MIN_MATCH = 0.04;
function matchBox(d: DefectItem, corners: Point[]): Rect {
  const b = boxOnSide(d.bbox, corners);
  if (d.type !== 'SCRATCH') return b;
  const [w, h] = [Math.max(b.w, MIN_MATCH), Math.max(b.h, MIN_MATCH)];
  return { x: b.x - (w - b.w) / 2, y: b.y - (h - b.h) / 2, w, h };
}

/**
 * How well two findings line up on the container itself (0..1), or null when one of the photos has
 * no marked corners. Below the limit they count as different damage.
 */
export function overlapOnSide(before: CameraCapture, a: DefectItem, now: CameraCapture, b: DefectItem): number | null {
  if (!before.rustScan || !now.rustScan || before.rustScan.wholePhoto || now.rustScan.wholePhoto) return null;
  const share = overlap(matchBox(a, before.rustScan.corners), matchBox(b, now.rustScan.corners));
  return share >= SAME_DAMAGE_OVERLAP ? share : 0;
}

/** Rise since the earlier scan, in points, needed to call rust new; the model is off by about 1 point. */
const MIN_INCREASE = 2;

/** New or old for a whole rust panel, from its rust % then and now. Null when the earlier % is unknown. */
export function rustPanelAge(d: DefectItem, before: CameraCapture, now: CameraCapture): { isNew: boolean; note?: string } | null {
  const pct = (c: CameraCapture) => c.rustScan?.panels.find((p) => p.index === d.panelSection)?.pct;
  const [was, is] = [pct(before), pct(now)];
  if (!d.rustPanel || was === undefined || is === undefined) return null;
  if (was > now.rustScan!.thresholdPct) return { isNew: false };
  return is - was < MIN_INCREASE ? { isNew: false, note: `Hardly changed, ${was}% rust before` } : { isNew: true };
}

/** Rust % from which a panel counts as major. PLACEHOLDER: decide with the depot. */
const MAJOR_FROM = 20;

function panelBounds(scan: RustScan, box: PanelBox): Rect {
  const quad = panelQuad(scan.corners, box);
  const xs = quad.map((q) => q[0]);
  const ys = quad.map((q) => q[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

/** Is this finding's box a whole panel? Findings from the database do not say so themselves. */
export function coversPanel(d: DefectItem, scan: RustScan): boolean {
  return scan.panels.some((p) => {
    const b = panelBounds(scan, p.box);
    // The database keeps a box inside the photo and to 4 decimals.
    const [x, y] = [Math.max(0, b.x), Math.max(0, b.y)];
    return Math.abs(x - d.bbox.x) < 0.1 && Math.abs(y - d.bbox.y) < 0.1 && Math.abs(Math.min(b.w, 100 - x) - d.bbox.w) < 0.1 && Math.abs(Math.min(b.h, 100 - y) - d.bbox.h) < 0.1;
  });
}

/** "Rust 14.2% of panel L1", "Dent, minor, about 12 mm deep", or just type and severity. */
export function findingLabel(d: DefectItem, scan?: RustScan): string {
  const panel = d.rustPanel ? scan?.panels.find((p) => p.index === d.panelSection) : undefined;
  if (panel) return `Rust ${panel.pct}% of panel ${panelCode(d.side, panel.index)}`;
  const name = defectLabel(d.type, d.severity);
  return d.type === 'DENT' && d.depthEstMm !== undefined && d.depthMm === undefined ? `${name}, about ${d.depthEstMm} mm deep` : name;
}

/** Turns every panel over the limit into one finding covering the whole panel; one a person dismissed stays away. */
export function rustOnSide(capture: CameraCapture, isoCode: string, limitPct: number): CameraCapture {
  const scan = capture.rustScan;
  const size = sideSizeCm(isoCode, capture.side);
  if (!scan || !size || !hasPanels(capture.side)) return capture;
  const areaCm2 = round((size[0] * size[1]) / scan.panels.length);
  const made = capture.defects.filter((d) => d.rustPanel);
  const rustScan = { ...scan, thresholdPct: limitPct, panels: scan.panels.map((p) => ({ ...p, over: p.pct > limitPct })) };
  const found = rustScan.panels.filter((p) => p.over && !p.dismissed).map((p): DefectItem => {
    const old = made.find((d) => d.panelSection === p.index);
    if (old) return old;
    const bbox = panelBounds(scan, p.box);
    const d: DefectItem = {
      id: `${capture.side.toLowerCase()}-rust-${p.index}`,
      markerNumber: 0,
      type: 'RUST',
      label: '',
      severity: p.pct >= MAJOR_FROM ? 'MAJOR' : 'MODERATE',
      side: capture.side,
      panelSection: p.index,
      rustPanel: true,
      areaCm2,
      confidence: 1,
      isNewDamage: false,
      bbox,
      hotspot: { cx: bbox.x + bbox.w / 2, cy: bbox.y + bbox.h / 2, r: Math.min(bbox.w, bbox.h) / 2, intensity: Math.min(0.95, 0.5 + p.pct / 100) },
    };
    return { ...d, label: findingLabel(d, rustScan) };
  });
  return { ...capture, rustScan, defects: [...capture.defects.filter((d) => !d.rustPanel), ...found] };
}

/** Sizes every finding and adds the rust panels over the limit, right before a scan is saved. */
export function finishScan(unsized: InspectionRecord, rateCard: RateCard): InspectionRecord {
  const insp = sizeDamage(unsized, rateCard);
  return numberFindings({
    ...insp,
    captures: Object.fromEntries(
      Object.entries(insp.captures).map(([side, c]) => [side, rustOnSide(c, insp.isoCode, rateCard.rustLimitPct)]),
    ) as InspectionRecord['captures'],
  });
}

/** Range of the slider on Repair rates; the backend refuses anything outside it. */
export const RUST_LIMIT = { min: 1, max: 50 };

/** The limit a scan was judged by, else the one in its rates. */
export const rustLimitOf = (insp: InspectionRecord, rateCard: RateCard) =>
  SIDES.map((s) => insp.captures[s].rustScan?.thresholdPct).find((v) => v !== undefined) ?? rateCard.rustLimitPct;

/** Marks a rust finding a person removed, so moving the limit does not bring it back. */
export function dismissRust(capture: CameraCapture, defectId: string): RustScan | undefined {
  const finding = capture.defects.find((d) => d.id === defectId);
  if (!capture.rustScan || !finding?.rustPanel) return capture.rustScan;
  return {
    ...capture.rustScan,
    panels: capture.rustScan.panels.map((p) => (p.index === finding.panelSection ? { ...p, dismissed: true } : p)),
  };
}
