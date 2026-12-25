import type { CameraCapture, ContainerSide, DefectItem, InspectionRecord, RustScan } from '@/types/cdd';
import { estimateAreaCm2, findEntryScan } from '@/lib/damage-review';
import { gradeDent } from '@/lib/dent';
import { estimateLengthCm, lengthOfBox, roughSizeCm } from '@/lib/measure';

/**
 * The Damage API finds rust and dents. Rust is measured as a % of each of 2 x 2 panels. A panel over
 * the limit (the slider on Sync & rates) becomes one finding covering its full area.
 */
export const DAMAGE_API_URL = process.env.NEXT_PUBLIC_DAMAGE_API_URL ?? 'http://localhost:4446';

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
  }[];
}

const round = (v: number) => Math.round(v * 100) / 100;

/** Keeps what the app shows and compares, with coordinates in % of the photo. */
export function toRustScan(r: DetectResult, limitPct: number): RustScan {
  if (!r.damage_types_checked.includes('RUST')) throw new Error('Rust model is not ready on the server');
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

/** The dents in a /detect response. Size and severity follow once the container size is known. */
export function toDents(r: DetectResult, side: ContainerSide, inspectionId: string, scan?: RustScan): DefectItem[] {
  if (!r.damage_types_checked.includes('DENT')) throw new Error('Dent model is not ready on the server');
  return r.detections.filter((d) => d.defect_type === 'DENT').map((d, i): DefectItem => {
    const [x, y] = [(d.x1 / r.image_width) * 100, (d.y1 / r.image_height) * 100];
    const bbox = { x, y, w: (d.x2 / r.image_width) * 100 - x, h: (d.y2 / r.image_height) * 100 - y };
    return {
      id: `${inspectionId}-${side.toLowerCase()}-ai-${i + 1}`,
      markerNumber: i + 1,
      type: 'DENT',
      label: 'Dent',
      severity: 'MINOR',
      side,
      panelSection: panelOf(bbox, scan),
      areaCm2: 0,
      depthRelief: d.relief ?? 0,
      confidence: d.confidence,
      isNewDamage: true,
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

/** The 4 corners of a photo box on the flat container side (0..1). */
function flatten(box: Rect, corners: Point[]): Point[] {
  const [a, b, , d] = corners;
  const { g, h } = perspective(corners);
  const flat = ([x, y]: Point): Point => {
    const [m1, m2] = [b[0] - a[0] + g * b[0] - g * x, d[0] - a[0] + h * d[0] - h * x];
    const [m3, m4] = [b[1] - a[1] + g * b[1] - g * y, d[1] - a[1] + h * d[1] - h * y];
    const det = m1 * m4 - m2 * m3;
    return [((x - a[0]) * m4 - m2 * (y - a[1])) / det, (m1 * (y - a[1]) - m3 * (x - a[0])) / det];
  };
  return ([[box.x, box.y], [box.x + box.w, box.y], [box.x + box.w, box.y + box.h], [box.x, box.y + box.h]] as Point[]).map(flat);
}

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
 * ISO code. The rear end, or an unknown code, falls back to a rough guess.
 */
export function boxSizeCm(box: Rect, capture: CameraCapture, isoCode: string): { areaCm2: number; lengthCm: number; shortCm: number } {
  const size = hasPanels(capture.side) ? sideSizeCm(isoCode, capture.side) : null;
  if (!size) return { areaCm2: estimateAreaCm2(box, capture), lengthCm: estimateLengthCm(box, capture), shortCm: Math.min(...roughSizeCm(box, capture)) };
  const inside = (v: number) => Math.min(1, Math.max(0, v));
  const p = flatten(box, capture.rustScan?.corners ?? WHOLE_PHOTO).map(([u, v]) => [inside(u) * size[0], inside(v) * size[1]]);
  const twice = p.reduce((sum, [x, y], i) => sum + x * p[(i + 1) % 4][1] - p[(i + 1) % 4][0] * y, 0);
  const xs = p.map((q) => q[0]);
  const ys = p.map((q) => q[1]);
  const [w, h] = [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
  return { areaCm2: Math.round(Math.abs(twice) * 5) / 10, lengthCm: lengthOfBox(w, h), shortCm: Math.min(w, h) };
}

/** Sets area and panel of every finding on the left, right and roof, except whole rust panels, and grades dents on all sides. */
export function sizeDamage(insp: InspectionRecord): InspectionRecord {
  const captures = { ...insp.captures };
  for (const side of [...PANEL_SIDES, 'REAR'] as ContainerSide[]) {
    const capture = captures[side];
    if (!capture?.defects.length || !sideSizeCm(insp.isoCode, side)) continue;
    captures[side] = {
      ...capture,
      defects: capture.defects.map((d) => {
        if (AUTO_RUST_ID.test(d.id) || !(d.bbox.w > 0 && d.bbox.h > 0)) return d;
        const size = boxSizeCm(d.bbox, capture, insp.isoCode);
        const graded = gradeDent(d, size);
        return hasPanels(side) ? { ...graded, areaCm2: size.areaCm2, panelSection: panelOf(d.bbox, capture.rustScan) } : graded;
      }),
    };
  }
  return { ...insp, captures };
}

/** Numbers the findings 1, 2, 3... over the whole container, side by side. */
export function numberFindings(insp: InspectionRecord): InspectionRecord {
  let next = 0;
  const captures = { ...insp.captures };
  for (const side of ['LEFT', 'TOP', 'RIGHT', 'REAR'] as ContainerSide[]) {
    captures[side] = { ...captures[side], defects: captures[side].defects.map((d) => ({ ...d, markerNumber: ++next })) };
  }
  return { ...insp, captures };
}

/** Same value as same_damage_iou in the Damage API's config.yaml. */
const SAME_DAMAGE_OVERLAP = 0.3;
const WHOLE_PHOTO: Point[] = [[0, 0], [100, 0], [100, 100], [0, 100]];

/**
 * Marks each finding as new or already there. Without an entry photo of that
 * side nothing can be proven new, so it is left for a person to decide.
 */
export function markNewDamage(insp: InspectionRecord, entry: InspectionRecord | null): InspectionRecord {
  const captures = { ...insp.captures };
  for (const capture of Object.values(insp.captures) as CameraCapture[]) {
    const before = entry?.captures[capture.side];
    // Corners only help when both photos have them; one-sided they would shift the boxes apart.
    const marked = [before, capture].every((c) => c?.rustScan && !c.rustScan.wholePhoto);
    const onSide = (c: CameraCapture, d: DefectItem) => boxOnSide(d.bbox, marked ? c.rustScan!.corners : WHOLE_PHOTO);
    captures[capture.side] = {
      ...capture,
      defects: capture.defects.map((d) => {
        if (insp.stage === 'At Entry') return { ...d, isNewDamage: false };
        if (!before?.width) return { ...d, isNewDamage: false, label: `${d.label} (check: no entry scan)` };
        const known = before.defects.some(
          (e) => e.type === d.type && overlap(onSide(before, e), onSide(capture, d)) >= SAME_DAMAGE_OVERLAP,
        );
        return { ...d, isNewDamage: !known };
      }),
    };
  }
  return { ...insp, captures };
}

/** Rise since entry, in points, needed to call rust new; the model is off by about 1 point. */
const MIN_INCREASE = 2;
/** Rust % from which a panel counts as major. PLACEHOLDER: decide with the depot. */
const MAJOR_FROM = 20;
/** Findings made here end like this; rust marked by hand does not, and is left alone. */
export const AUTO_RUST_ID = /-rust-\d+$/;

/**
 * Turns every panel over the limit into one finding covering the whole panel.
 * It is new only when the entry scan proves the panel was under the limit then.
 * Runs again when the limit moves, keeping what a person changed on a finding.
 */
export function applyRustLimit(unsized: InspectionRecord, entry: InspectionRecord | null, limitPct: number): InspectionRecord {
  const insp = sizeDamage(unsized);
  const captures = { ...insp.captures };
  // Numbers run on across the sides, so each number is used once per container.
  let marker = Math.max(0, ...Object.values(insp.captures).flatMap((c) => c.defects.map((d) => d.markerNumber)));
  for (const capture of Object.values(insp.captures) as CameraCapture[]) {
    const scan = capture.rustScan;
    const size = sideSizeCm(insp.isoCode, capture.side);
    if (!scan || !size || !hasPanels(capture.side)) continue;
    const areaCm2 = round((size[0] * size[1]) / scan.panels.length);

    const before = entry?.captures[capture.side]?.rustScan;
    const made = capture.defects.filter((d) => AUTO_RUST_ID.test(d.id));
    const kept = capture.defects.filter((d) => !AUTO_RUST_ID.test(d.id));
    const panels = scan.panels.map((p) => ({ ...p, over: p.pct > limitPct }));

    const found = panels.filter((p) => p.over && !p.dismissed).map((p): DefectItem => {
      const was = before?.panels.find((b) => b.index === p.index)?.pct;
      const small = was !== undefined && was <= limitPct && p.pct - was < MIN_INCREASE;
      const isNewDamage = insp.stage !== 'At Entry' && was !== undefined && was <= limitPct && !small;
      const old = made.find((d) => d.panelSection === p.index);
      if (old) return { ...old, isNewDamage, areaCm2 };

      const check =
        insp.stage === 'At Entry' ? '' : was === undefined ? ' (check: no entry scan)' : small ? ` (check: ${was}% at entry)` : '';
      const quad = panelQuad(scan.corners, p.box);
      const xs = quad.map((q) => q[0]);
      const ys = quad.map((q) => q[1]);
      const bbox = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
      return {
        id: `${insp.id}-${capture.side.toLowerCase()}-rust-${p.index}`,
        markerNumber: ++marker,
        type: 'RUST',
        label: `Rust ${p.pct}% of panel ${panelCode(capture.side, p.index)}${check}`,
        severity: p.pct >= MAJOR_FROM ? 'MAJOR' : 'MODERATE',
        side: capture.side,
        panelSection: p.index,
        areaCm2,
        confidence: 1,
        isNewDamage,
        bbox,
        hotspot: { cx: bbox.x + bbox.w / 2, cy: bbox.y + bbox.h / 2, r: Math.min(bbox.w, bbox.h) / 2, intensity: Math.min(0.95, 0.5 + p.pct / 100) },
      };
    });
    captures[capture.side] = { ...capture, rustScan: { ...scan, thresholdPct: limitPct, panels }, defects: [...kept, ...found] };
  }
  const all = Object.values(captures).flatMap((c) => c.defects);
  const riskLevel = all.some((d) => d.severity === 'MAJOR') ? 'HIGH' : all.length > 0 ? 'MEDIUM' : 'LOW';
  return { ...insp, captures, riskLevel };
}

/** Applies a new limit to every inspection with a rust scan; approved ones stay as approved. */
export function applyRustLimitToAll(all: InspectionRecord[], limitPct: number): InspectionRecord[] {
  return all.map((i) =>
    i.status === 'Approved' || !Object.values(i.captures).some((c) => c.rustScan)
      ? i
      : applyRustLimit(i, i.stage === 'At Entry' ? null : findEntryScan(i, all), limitPct),
  );
}

export const RUST_LIMIT = { min: 1, max: 50, default: 10 };
const LIMIT_KEY = 'rustLimitPct';

export function savedRustLimit(): number {
  if (typeof window === 'undefined') return RUST_LIMIT.default;
  const v = Number(localStorage.getItem(LIMIT_KEY));
  return v >= RUST_LIMIT.min && v <= RUST_LIMIT.max ? v : RUST_LIMIT.default;
}

export const saveRustLimit = (pct: number) => localStorage.setItem(LIMIT_KEY, String(pct));

/** Marks a rust finding a person removed, so moving the limit does not bring it back. */
export function dismissRust(capture: CameraCapture, defectId: string): RustScan | undefined {
  const finding = capture.defects.find((d) => d.id === defectId);
  if (!capture.rustScan || !finding || !AUTO_RUST_ID.test(defectId)) return capture.rustScan;
  return {
    ...capture.rustScan,
    panels: capture.rustScan.panels.map((p) => (p.index === finding.panelSection ? { ...p, dismissed: true } : p)),
  };
}
