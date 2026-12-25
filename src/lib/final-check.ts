import type { CameraCapture, ContainerSide, DefectItem, InspectionRecord, MeasureRules, RustScan } from '@/types/cdd';
import { SIDES, reviewOf } from '@/lib/damage-review';
import { classOf } from '@/lib/damage-class';
import { AUTO_RUST_ID, pointOnPhoto, rustSpots } from '@/lib/rust';

/**
 * The operator's final check of one inspection: every finding that matters is judged one by one, and
 * every photo is looked over once for damage the AI missed.
 */
export interface FinalCheck {
  /** Findings a person confirmed, corrected or added. */
  checked: string[];
  /** Findings a person removed because they were not damage. */
  removed: string[];
  /** Sides looked over for missed damage. */
  sides: ContainerSide[];
  by?: string;
  at?: string;
}

export const EMPTY_CHECK: FinalCheck = { checked: [], removed: [], sides: [] };
export const isManual = (d: DefectItem) => d.id.startsWith('manual-');

/** Below this score the model itself is unsure, so a person looks at the finding whatever its size. */
export const UNSURE = 0.35;

/** Findings that change the bill or that the AI is unsure of. The rest is small wear, confirmed together. */
export function needsOwnLook(d: DefectItem, rules: MeasureRules): boolean {
  return (
    reviewOf(d, rules).billable || d.severity === 'MODERATE' || d.severity === 'MAJOR' ||
    d.type === 'HOLE' || d.confidence < UNSURE
  );
}

/** What is still open on one side. */
export function sideProgress(insp: InspectionRecord, side: ContainerSide, check: FinalCheck, rules: MeasureRules) {
  const capture = insp.captures[side];
  const defects = capture?.defects ?? [];
  const open = defects.filter((d) => !check.checked.includes(d.id));
  const looked = check.sides.includes(side);
  return {
    hasPhoto: Boolean(capture?.width || capture?.imageUrl),
    main: defects.filter((d) => needsOwnLook(d, rules)),
    small: defects.filter((d) => !needsOwnLook(d, rules)),
    open: open.length,
    looked,
    done: looked && open.length === 0,
  };
}

export const checkIsComplete = (insp: InspectionRecord, check: FinalCheck, rules: MeasureRules) =>
  SIDES.every((s) => sideProgress(insp, s, check, rules).done);

/* ---------- damages that share the same spot ---------- */

type Point = [number, number];
type Rect = DefectItem['bbox'];

function inPolygon([x, y]: Point, poly: Point[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A quick test for many points: is this point on any of the spots? */
function hitTest(spots: Point[][]) {
  const boxed = spots.map((s) => {
    const xs = s.map((p) => p[0]);
    const ys = s.map((p) => p[1]);
    return { s, x1: Math.min(...xs), x2: Math.max(...xs), y1: Math.min(...ys), y2: Math.max(...ys) };
  });
  return (p: Point) =>
    boxed.some((b) => p[0] >= b.x1 && p[0] <= b.x2 && p[1] >= b.y1 && p[1] <= b.y2 && inPolygon(p, b.s));
}

/** Rust spot under a click, or -1. */
export const spotAt = (spots: Point[][], p: Point) => spots.findIndex((s) => inPolygon(p, s));

const shared = (a: Rect, b: Rect) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / Math.min(a.w * a.h, b.w * b.h) : 0;
};

export interface Overlaps {
  /** Share of the finding's box that is rusty, 0..1. */
  rust: number;
  /** Findings of another kind on the same spot. */
  others: DefectItem[];
  /** Rust panel, charged as a whole, that this finding lies in. */
  panel?: DefectItem;
}

/**
 * Each model looks for one kind of damage only, so a rusty dent comes back twice, once from each.
 * This ties the two together again, so a person sees one spot with two damages.
 */
export function overlapsOf(d: DefectItem, capture: CameraCapture): Overlaps {
  const sameKind = (o: DefectItem) => classOf(o.type).id === classOf(d.type).id;
  const others = capture.defects.filter((o) => o.id !== d.id && !sameKind(o) && !AUTO_RUST_ID.test(o.id) && shared(d.bbox, o.bbox) >= 0.3);
  if (AUTO_RUST_ID.test(d.id)) return { rust: 0, others };
  let rust = 0;
  if (capture.rustScan && d.type !== 'RUST') {
    const N = 14;
    const hit = hitTest(rustSpots(capture.rustScan));
    for (let i = 0; i < N * N; i++) {
      if (hit([d.bbox.x + (((i % N) + 0.5) / N) * d.bbox.w, d.bbox.y + ((Math.floor(i / N) + 0.5) / N) * d.bbox.h])) rust++;
    }
    rust /= N * N;
  }
  const panel = d.type === 'RUST' ? undefined : capture.defects.find((o) => AUTO_RUST_ID.test(o.id) && shared(d.bbox, o.bbox) >= 0.5);
  return { rust, others, panel };
}

/* ---------- correcting the rust area ---------- */

/** Rust % of each panel by the outlines, seen straight on. */
function outlinePct(scan: RustScan, spots: Point[][]): number[] {
  const N = 90;
  const hit = hitTest(spots);
  const at = pointOnPhoto(scan.corners);
  return scan.panels.map(({ box: [u1, v1, u2, v2] }) => {
    let n = 0;
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      if (hit(at(u1 + ((i + 0.5) / N) * (u2 - u1), v1 + ((j + 0.5) / N) * (v2 - v1)))) n++;
    }
    return (n / (N * N)) * 100;
  });
}

/**
 * Applies a person's corrections to the rust area. The model's own % stays the base: only the
 * difference the corrections make is added or taken off, so without corrections nothing changes.
 */
export function editRust(scan: RustScan, edits: NonNullable<RustScan['edits']>): RustScan {
  const next = { ...scan, edits };
  const before = outlinePct(scan, scan.spots);
  const after = outlinePct(scan, rustSpots(next));
  return {
    ...next,
    panels: scan.panels.map((p, i) => {
      const modelPct = p.modelPct ?? p.pct;
      const pct = rustSpots(next).length === 0 ? 0 : Math.min(100, Math.max(0, modelPct + after[i] - before[i]));
      return { ...p, modelPct, pct: Math.round(pct * 100) / 100 };
    }),
  };
}

/* ---------- kept on this computer ---------- */

interface Saved {
  at: number;
  check: FinalCheck;
  status: InspectionRecord['status'];
  sides: Partial<Record<ContainerSide, { stamp: string; defects: DefectItem[]; rustScan?: RustScan }>>;
}

const KEY = 'finalCheck:';
const KEEP = 30;
/** Digits only: the database may write the same time in another format. */
const stamp = (c: CameraCapture) => c.timestamp.replace(/\D/g, '').slice(0, 14);

function read(id: string): Saved | null {
  if (typeof window === 'undefined') return null;
  try {
    return JSON.parse(localStorage.getItem(KEY + id) ?? 'null');
  } catch {
    return null;
  }
}

const checks = new Map<string, FinalCheck | undefined>();

export function savedCheck(id: string): FinalCheck | undefined {
  if (!checks.has(id)) checks.set(id, read(id)?.check);
  return checks.get(id);
}

/** Saves the checked findings of an inspection. Returns false when the browser has no room left. */
export function saveCheck(insp: InspectionRecord, check: FinalCheck): boolean {
  checks.set(insp.id, check);
  const sides: Saved['sides'] = {};
  for (const s of SIDES) {
    const c = insp.captures[s];
    if (c) sides[s] = { stamp: stamp(c), defects: c.defects, rustScan: c.rustScan };
  }
  const value = JSON.stringify({ at: Date.now(), check, status: insp.status, sides } satisfies Saved);
  const old = Object.keys(localStorage)
    .filter((k) => k.startsWith(KEY) && k !== KEY + insp.id)
    .sort((a, b) => (read(b.slice(KEY.length))?.at ?? 0) - (read(a.slice(KEY.length))?.at ?? 0));
  for (const k of old.splice(KEEP - 1)) localStorage.removeItem(k);
  try {
    localStorage.setItem(KEY + insp.id, value);
    return true;
  } catch {
    return false;
  }
}

/** Puts the checked findings back on an inspection loaded from the database, unless a side was scanned again since. */
export function restoreCheck(insp: InspectionRecord): InspectionRecord {
  const saved = read(insp.id);
  if (!saved) return insp;
  const captures = { ...insp.captures };
  let same = true;
  for (const s of SIDES) {
    const mine = saved.sides[s];
    if (!captures[s] || !mine) continue;
    if (mine.stamp !== stamp(captures[s])) same = false;
    else captures[s] = { ...captures[s], defects: mine.defects, rustScan: mine.rustScan };
  }
  return same ? { ...insp, captures, status: saved.status } : insp;
}
