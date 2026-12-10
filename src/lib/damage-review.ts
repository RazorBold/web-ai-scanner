import { ContainerSide, DefectItem, DefectReview, DefectType, InspectionRecord, RateCard, SeverityLevel } from '@/types/cdd';
import { calculateDefectCost } from '@/lib/iso6346';

export const SIDES: ContainerSide[] = ['LEFT', 'TOP', 'RIGHT', 'REAR'];

export const SEVERITY_ORDER: SeverityLevel[] = ['SLIGHTLY', 'MINOR', 'MODERATE', 'MAJOR'];

export const SEVERITY_WORD: Record<SeverityLevel, string> = {
  SLIGHTLY: 'light',
  MINOR: 'minor',
  MODERATE: 'moderate',
  MAJOR: 'major',
};

const TYPE_WORD: Record<DefectType, string> = {
  DENT: 'Dent',
  DEFORMATION: 'Deformation',
  RUST: 'Rust',
  SCRATCH: 'Scratch',
  CRACK: 'Crack',
  HOLE: 'Hole',
  STAIN: 'Stain',
  SEAL_ANOMALY: 'Seal problem',
};

export function defectLabel(type: DefectType, severity: SeverityLevel) {
  return `${TYPE_WORD[type]}, ${SEVERITY_WORD[severity]}`;
}

/**
 * What applies to a finding nobody has decided on yet:
 * light and minor marks count as normal wear; anything new and worse is billed.
 */
export function defaultReview(d: DefectItem): DefectReview {
  const tolerated = d.severity === 'SLIGHTLY' || d.severity === 'MINOR';
  return { tolerated, billable: d.isNewDamage && !tolerated };
}

export function reviewOf(d: DefectItem): DefectReview & { decided: boolean } {
  return { ...(d.review ?? defaultReview(d)), decided: Boolean(d.review) };
}

export function allDefects(insp: InspectionRecord): DefectItem[] {
  return SIDES.flatMap((s) => insp.captures[s]?.defects ?? []);
}

export function reviewTotals(insp: InspectionRecord, rateCard: RateCard) {
  let decided = 0;
  let tolerated = 0;
  let billableCount = 0;
  let billableCost = 0;
  const defects = allDefects(insp);
  for (const d of defects) {
    const r = reviewOf(d);
    if (r.decided) decided += 1;
    if (r.tolerated) tolerated += 1;
    if (r.billable) {
      billableCount += 1;
      billableCost += calculateDefectCost(d, rateCard);
    }
  }
  return { total: defects.length, decided, tolerated, billableCount, billableCost };
}

/**
 * The scan to compare against: the linked entry scan, else an earlier scan of
 * the same container. Null when none is on file.
 */
export function findEntryScan(current: InspectionRecord, all: InspectionRecord[]) {
  return (
    (current.previousInspectionId ? all.find((i) => i.id === current.previousInspectionId) : undefined) ??
    all.find((i) => i.id !== current.id && i.containerId === current.containerId && i.stage === 'At Entry') ??
    null
  );
}

/** Types a person can pick when marking damage by hand (seal problems are not drawn as boxes). */
export const MARKABLE_TYPES: DefectType[] = ['DENT', 'DEFORMATION', 'RUST', 'SCRATCH', 'CRACK', 'HOLE', 'STAIN'];

export function typeWord(type: DefectType) {
  return TYPE_WORD[type];
}

export const HEAT_INTENSITY: Record<SeverityLevel, number> = { SLIGHTLY: 0.6, MINOR: 0.7, MODERATE: 0.84, MAJOR: 0.95 };

/**
 * Rough area of a box drawn on a photo, in cm². Assumes the frame spans about
 * 16 m for a portal line scan and 3 m for a close-up, same as the dataset import.
 */
export function estimateAreaCm2(box: { w: number; h: number }, frame: { width?: number; height?: number }) {
  const aspect = frame.width && frame.height ? frame.width / frame.height : 16 / 9;
  const sceneW = aspect > 2.5 ? 1600 : 300;
  const sceneH = sceneW / aspect;
  return Math.round((box.w / 100) * sceneW * (box.h / 100) * sceneH * 10) / 10;
}
