import type { ContainerSide, InspectionRecord, LockingBar, LockingBarStatus } from '@/types/cdd';
import { SIDES, allDefects } from '@/lib/damage-review';

/* Tiang pintu, dan kondisi kontainer dibanding scan sebelumnya. */

/** Bentuk yang dikirim model. `no` mengikuti tingkat keyakinan, bukan posisi. */
export interface DetectedBar {
  no: number;
  status: LockingBarStatus;
  alasan: string;
  lengkungan_persen: number | null;
  confidence: number;
  bbox: [number, number, number, number];
}

export const BAR_STATUS: Record<LockingBarStatus, { label: string; className: string }> = {
  LURUS: { label: 'Straight', className: 'text-ok' },
  BENGKOK: { label: 'Bent', className: 'text-signal-700' },
  'CEK MANUAL': { label: 'Check manually', className: 'text-ink' },
};

/** Urutkan dari kiri ke kanan, supaya tiang yang sama bisa dicocokkan antara dua scan. */
export function toLockingBars(bars: DetectedBar[]): LockingBar[] {
  return [...bars]
    .sort((a, b) => a.bbox[0] + a.bbox[2] - b.bbox[0] - b.bbox[2])
    .map((b) => ({ photoNo: b.no, status: b.status, aiStatus: b.status, curvePercent: b.lengkungan_persen }));
}

export function describeBars(bars: LockingBar[] | undefined): string {
  if (!bars) return 'Not checked';
  if (bars.length === 0) return 'None found in the photo';
  const parts = (['LURUS', 'BENGKOK', 'CEK MANUAL'] as const).flatMap((status) => {
    const count = bars.filter((b) => b.status === status).length;
    return count ? [`${count} ${status === 'CEK MANUAL' ? 'to check' : BAR_STATUS[status].label.toLowerCase()}`] : [];
  });
  return parts.join(', ');
}

export type BarResult = 'NEW' | 'SAME' | 'STRAIGHT' | 'CHECK';

export interface BarRow {
  before?: LockingBar;
  after?: LockingBar;
  result: BarResult;
}

/** Null kalau salah satu scan tidak punya hasil cek tiang. */
export function compareBars(before: LockingBar[] | undefined, after: LockingBar[] | undefined): BarRow[] | null {
  if (!before || !after) return null;
  // Jumlahnya beda berarti ada tiang yang tidak terlihat, jadi pasangannya tidak bisa dipastikan
  const matched = before.length === after.length;
  return Array.from({ length: Math.max(before.length, after.length) }, (_, i) => {
    const [a, b] = [before[i], after[i]];
    let result: BarResult = 'CHECK';
    if (matched && a.status !== 'CEK MANUAL' && b.status !== 'CEK MANUAL') {
      if (a.status === b.status) result = 'SAME';
      else result = b.status === 'BENGKOK' ? 'NEW' : 'STRAIGHT';
    }
    return { before: a, after: b, result };
  });
}

export interface Condition {
  /** worse: ada kerusakan baru. same: tidak ada. check: belum bisa dipastikan. */
  level: 'worse' | 'same' | 'check';
  newFindings: number;
  oldFindings: number;
  uncomparedFindings: number;
  /** Sisi yang hanya difoto di salah satu scan. */
  oneSided: ContainerSide[];
  bars: BarRow[] | null;
  newlyBent: number;
}

/** Bertambah rusak atau sama, dibanding scan sebelumnya dari kontainer yang sama. */
export function compareCondition(before: InspectionRecord, after: InspectionRecord): Condition {
  const defects = allDefects(after);
  const newFindings = defects.filter((d) => d.isNewDamage).length;
  const uncomparedFindings = defects.filter((d) => d.ageUnknown).length;
  const oneSided = SIDES.filter((s) => Boolean(before.captures[s].imageUrl) !== Boolean(after.captures[s].imageUrl));
  const bars = compareBars(before.captures.REAR.lockingBars, after.captures.REAR.lockingBars);
  const newlyBent = bars?.filter((b) => b.result === 'NEW').length ?? 0;
  const unsure =
    uncomparedFindings > 0 || oneSided.length > 0 || !bars || bars.length === 0 || bars.some((b) => b.result === 'CHECK');
  return {
    level: newFindings + newlyBent > 0 ? 'worse' : unsure ? 'check' : 'same',
    newFindings,
    oldFindings: defects.length - newFindings - uncomparedFindings,
    uncomparedFindings,
    oneSided,
    bars,
    newlyBent,
  };
}
