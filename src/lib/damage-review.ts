import { ContainerSide, DefectItem, DefectReview, DefectType, InspectionRecord, MeasureRules, RateCard, SeverityLevel } from '@/types/cdd';
import { calculateDefectCost } from '@/lib/iso6346';
import { assessMeasured } from '@/lib/measure';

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
 * What applies to a finding nobody has decided on yet. With a measured size,
 * anything the price list charges nothing for is normal wear. Without one,
 * light and minor marks count as normal wear. Anything new and not normal wear is billed.
 */
export function defaultReview(d: DefectItem, rules: MeasureRules): DefectReview {
  const measured = assessMeasured(d, rules);
  const tolerated = measured ? measured.costIdr === 0 : d.severity === 'SLIGHTLY' || d.severity === 'MINOR';
  return { tolerated, billable: d.isNewDamage && !tolerated };
}

export function reviewOf(d: DefectItem, rules: MeasureRules): DefectReview & { decided: boolean } {
  return { ...(d.review ?? defaultReview(d, rules)), decided: Boolean(d.review) };
}

/**
 * A patch that records a new length, depth or bare-metal flag and, when the
 * size now decides it, the severity and label that go with it.
 */
export function measurementPatch(
  d: DefectItem,
  change: Pick<Partial<DefectItem>, 'lengthCm' | 'depthMm' | 'toMetal'>,
  rules: MeasureRules,
): Partial<DefectItem> {
  const next = { ...d, ...change };
  const measured = assessMeasured(next, rules);
  if (!measured) return change;
  return { ...change, severity: measured.severity, label: defectLabel(d.type, measured.severity) };
}

export function allDefects(insp: InspectionRecord | undefined): DefectItem[] {
	if (!insp || !insp.captures) return [];
	return SIDES.flatMap((s) => insp.captures[s]?.defects ?? []);
}

export function reviewTotals(
	insp: InspectionRecord | undefined,
	rateCard: RateCard,
) {
	let decided = 0;
	let tolerated = 0;
	let billableCount = 0;
	let billableCost = 0;
	const defects = allDefects(insp);
	for (const d of defects) {
		const r = reviewOf(d, rateCard.measure);
		if (r.decided) decided += 1;
		if (r.tolerated) tolerated += 1;
		if (r.billable) {
			billableCount += 1;
			billableCost += calculateDefectCost(d, rateCard);
		}
	}
	return {
		total: defects.length,
		decided,
		tolerated,
		billableCount,
		billableCost,
	};
}

/**
 * The scan to compare against: the linked entry scan, else an earlier scan of
 * the same container. Null when none is on file.
 */
export function findEntryScan(current: InspectionRecord, all: InspectionRecord[]) {
  const number = (i: InspectionRecord) => i.containerId.replace(/\s/g, '').toUpperCase();
  return (
    (current.previousInspectionId ? all.find((i) => i.id === current.previousInspectionId) : undefined) ??
    all.find((i) => i.id !== current.id && number(i) === number(current) && i.stage === 'At Entry') ??
    null
  );
}

/** Types a person can pick when marking damage by hand (the four classes the reports are split into). */
export const MARKABLE_TYPES: DefectType[] = ['RUST', 'DENT', 'HOLE', 'SCRATCH'];

export function typeWord(type: DefectType) {
  return TYPE_WORD[type];
}

export const HEAT_INTENSITY: Record<SeverityLevel, number> = { SLIGHTLY: 0.6, MINOR: 0.7, MODERATE: 0.84, MAJOR: 0.95 };

/**
 * Rough area of a box drawn on a photo, in cm², for when the container size cannot
 * be used (rear end, unknown ISO code). Assumes the frame spans about
 * 16 m for a portal line scan and 3 m for a close-up, same as the dataset import.
 */
export function estimateAreaCm2(box: { w: number; h: number }, frame: { width?: number; height?: number }) {
  const aspect = frame.width && frame.height ? frame.width / frame.height : 16 / 9;
  const sceneW = aspect > 2.5 ? 1600 : 300;
  const sceneH = sceneW / aspect;
  return Math.round((box.w / 100) * sceneW * (box.h / 100) * sceneH * 10) / 10;
}
