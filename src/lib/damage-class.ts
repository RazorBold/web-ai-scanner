import type { DefectItem, DefectType, InspectionRecord, RateCard } from '@/types/cdd';
import { SEVERITY_WORD, allDefects, reviewOf, typeWord } from '@/lib/damage-review';
import { calculateDefectCost, formatCurrency, getDefectColor } from '@/lib/iso6346';
import { DENT_DEEP_MM } from '@/lib/dent';
import { assessMeasured } from '@/lib/measure';

/** The damage classes every page is split into. */
export interface DamageClass {
  id: 'rust' | 'dent' | 'hole' | 'scratch' | 'other';
  label: string;
  types: DefectType[];
  /** False while no model looks for it: only what a person marks shows up. */
  detected: boolean;
  /** The model is still being tried out: every finding needs a person's yes before it counts. */
  trial?: boolean;
}

export const DAMAGE_CLASSES: DamageClass[] = [
  { id: 'rust', label: 'Rust', types: ['RUST'], detected: true },
  { id: 'dent', label: 'Dent', types: ['DENT', 'DEFORMATION'], detected: true },
  { id: 'hole', label: 'Hole', types: ['HOLE'], detected: true, trial: true },
  { id: 'scratch', label: 'Scratch', types: ['SCRATCH'], detected: true, trial: true },
];
/** Cracks, stains and seal problems on older surveys. Shown only when there are any. */
export const OTHER_CLASS: DamageClass = { id: 'other', label: 'Other', types: ['CRACK', 'STAIN', 'SEAL_ANOMALY'], detected: false };

export const classColor = (c: DamageClass) => getDefectColor(c.types[0]).stroke;
export const classOf = (type: DefectType) => DAMAGE_CLASSES.find((c) => c.types.includes(type)) ?? OTHER_CLASS;

export interface ClassGroup extends DamageClass {
  defects: DefectItem[];
  fresh: number;
  costTotal: number;
  charged: number;
  chargedCount: number;
}

/** Findings split into the four classes, with what each class costs. */
export function groupByClass(defects: DefectItem[], rateCard: RateCard): ClassGroup[] {
  return [...DAMAGE_CLASSES, OTHER_CLASS]
    .map((c) => {
      const mine = defects.filter((d) => c.types.includes(d.type));
      const billed = mine.filter((d) => reviewOf(d, rateCard.measure).billable);
      const sum = (list: DefectItem[]) => list.reduce((s, d) => s + calculateDefectCost(d, rateCard), 0);
      return {
        ...c,
        defects: mine,
        fresh: mine.filter((d) => d.isNewDamage).length,
        costTotal: sum(mine),
        charged: sum(billed),
        chargedCount: billed.length,
      };
    })
    .filter((g) => g.id !== 'other' || g.defects.length > 0);
}

export const inspectionGroups = (insp: InspectionRecord | undefined, rateCard: RateCard) => groupByClass(allDefects(insp), rateCard);

const num = (v: number, digits = 0) => v.toLocaleString('en-US', { maximumFractionDigits: digits });
const rp = (v: number) => `Rp ${v.toLocaleString('id-ID', { maximumFractionDigits: 2 })}`;

/** How a finding's price comes about, e.g. "880.4 cm² × Rp 135 × 1.45 (moderate)". Rates are always in rupiah. */
export function explainCost(d: DefectItem, rateCard: RateCard): string {
  if (d.unconfirmed) return 'No price until a person confirms it';
  const measured = assessMeasured(d, rateCard.measure);
  if (measured?.belowMinimum) return `Normal wear, ${measured.reason}`;
  if (measured?.basis === 'length') {
    const tier = rateCard.measure.scratchTiers.find((t) => t.upToCm == null || d.lengthCm! <= t.upToCm);
    return tier?.upToCm == null && tier
      ? `${num(d.lengthCm!, 1)} cm × ${rp(d.toMetal ? tier.metalIdr : tier.paintIdr)} per cm`
      : `Fixed price for ${num(d.lengthCm!, 1)} cm, ${measured.reason}`;
  }
  if (measured) return `Fixed price for ${num(d.depthMm!)} mm measured depth, ${measured.reason}`;
  if (d.type === 'SEAL_ANOMALY') return 'Fixed charge per container';
  const byArea = d.areaCm2 * rateCard.ratesPerCm2Idr[d.type] * rateCard.severityMultiplier[d.severity];
  if (byArea > 0 && byArea < rateCard.minimumIdr) return `Minimum price, ${rp(rateCard.minimumIdr)}`;
  const own = d.type === 'DEFORMATION' ? ` (${typeWord(d.type).toLowerCase()} rate)` : '';
  return `${num(d.areaCm2, 2)} cm² × ${rp(rateCard.ratesPerCm2Idr[d.type])}${own} × ${num(rateCard.severityMultiplier[d.severity], 2)} (${SEVERITY_WORD[d.severity]})`;
}

/** Why a finding is or is not charged. */
export function explainCharge(d: DefectItem, rateCard: RateCard): string {
  const r = reviewOf(d, rateCard.measure);
  if (r.decided) return r.billable ? 'Decided by a person' : r.tolerated ? 'Accepted as normal wear' : 'Not charged, decided by a person';
  if (r.billable) return 'New, needs repair';
  if (d.unconfirmed) return 'Not confirmed by a person yet';
  if (r.tolerated) return 'Normal wear';
  if (d.ageUnknown) return 'No earlier scan to compare';
  return d.ageNote ?? 'Already there in the earlier scan';
}

/** The price rule of a class in one or two sentences. */
export function classRule(c: DamageClass, rateCard: RateCard, rustLimitPct: number): string {
  const rate = (t: DefectType) => formatCurrency(rateCard.ratesPerCm2Idr[t], 'IDR');
  switch (c.id) {
    case 'rust':
      return `A panel with more than ${rustLimitPct}% rust is priced for its whole area: panel area × ${rate('RUST')} per cm² × severity.`;
    case 'dent':
      return `Dent area × ${rate('DENT')} per cm² × severity. Moderate from ${num(rateCard.areaLimits.dentModerateCm2)} cm², major above ${num(rateCard.areaLimits.dentMajorCm2)} cm², and one level worse when the depth, estimated from shading in the photo, is ${DENT_DEEP_MM} mm or more.`;
    case 'hole':
      return `Hole area × ${rate('HOLE')} per cm² × severity. Holes found by the AI count only after a person confirms them.`;
    case 'scratch':
      return 'Priced by length, measured along the scratch itself, from the scratch price list. Scratches found by the AI count only after a person confirms them.';
    default:
      return 'Cracks, stains and seal problems from older surveys.';
  }
}
