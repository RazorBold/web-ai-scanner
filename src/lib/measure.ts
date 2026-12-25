import { DefectItem, DefectType, MeasureRules, SeverityLevel } from '@/types/cdd';

/**
 * Example price lists, to be replaced with the depot's own tariff in Sync & rates.
 * Scratches are priced by length (and whether bare metal shows), dents by depth.
 */
export const DEFAULT_MEASURE_RULES: MeasureRules = {
  scratchMinCm: 10,
  scratchTiers: [
    { upToCm: 30, severity: 'MINOR', paintIdr: 0, metalIdr: 50000 },
    { upToCm: 100, severity: 'MODERATE', paintIdr: 75000, metalIdr: 150000 },
    { upToCm: null, severity: 'MAJOR', paintIdr: 1500, metalIdr: 2500 },
  ],
  dentMinMm: 10,
  dentTiers: [
    { upToMm: 25, severity: 'MINOR', action: 'Straighten', priceIdr: 150000 },
    { upToMm: 50, severity: 'MODERATE', action: 'Straighten and repaint', priceIdr: 400000 },
    { upToMm: null, severity: 'MAJOR', action: 'Patch or replace panel', priceIdr: 1500000 },
  ],
  dentWideCm: 100,
};

/** Types whose length is worth showing (measured from the box). */
export const LENGTH_TYPES: DefectType[] = ['SCRATCH', 'CRACK'];
/** Types priced by depth once someone measures it. */
export const DEPTH_TYPES: DefectType[] = ['DENT', 'DEFORMATION'];

export const showsLength = (type: DefectType) => LENGTH_TYPES.includes(type);
export const takesDepth = (type: DefectType) => DEPTH_TYPES.includes(type);

export interface Assessment {
  basis: 'length' | 'depth';
  severity: SeverityLevel;
  costIdr: number;
  /** Under the minimum, so normal wear with nothing to charge. */
  belowMinimum: boolean;
  /** Short reason shown next to the price, e.g. "under 10 mm". */
  reason: string;
}

type Measurable = Pick<DefectItem, 'type' | 'lengthCm' | 'depthMm' | 'toMetal'>;

/**
 * Severity and price from a measured size, or null when the finding has no
 * size to go by (then the per-cm² estimate applies).
 */
export function assessMeasured(d: Measurable, rules: MeasureRules): Assessment | null {
  if (d.type === 'SCRATCH' && d.lengthCm != null) {
    const len = d.lengthCm;
    if (len < rules.scratchMinCm) {
      return { basis: 'length', severity: 'SLIGHTLY', costIdr: 0, belowMinimum: true, reason: `under ${rules.scratchMinCm} cm` };
    }
    const tiers = rules.scratchTiers;
    const tier = tiers.find((t) => t.upToCm == null || len <= t.upToCm) ?? tiers[tiers.length - 1];
    const unit = d.toMetal ? tier.metalIdr : tier.paintIdr;
    const perCm = tier.upToCm == null;
    return {
      basis: 'length',
      severity: tier.severity,
      costIdr: perCm ? unit * len : unit,
      belowMinimum: false,
      reason: `${d.toMetal ? 'to bare metal' : 'paint only'}${perCm ? ', per cm' : ''}`,
    };
  }

  if (takesDepth(d.type) && d.depthMm != null) {
    const depth = d.depthMm;
    const tiers = rules.dentTiers;
    let i = depth < rules.dentMinMm ? -1 : tiers.findIndex((t) => t.upToMm == null || depth <= t.upToMm);
    if (i === -1 && depth >= rules.dentMinMm) i = tiers.length - 1;
    const base = i;
    const wide = d.lengthCm != null && d.lengthCm > rules.dentWideCm;
    if (wide && i < 1) i = Math.min(1, tiers.length - 1);
    const bumped = i > base;
    if (i < 0) {
      return { basis: 'depth', severity: 'SLIGHTLY', costIdr: 0, belowMinimum: true, reason: `under ${rules.dentMinMm} mm` };
    }
    const tier = tiers[i];
    return {
      basis: 'depth',
      severity: tier.severity,
      costIdr: tier.priceIdr,
      belowMinimum: false,
      reason: bumped ? `wider than ${rules.dentWideCm} cm` : tier.action.toLowerCase(),
    };
  }

  return null;
}

/** Length of a box in cm: its longest side, or the diagonal when it is closer to square. */
export function estimateLengthCm(box: { w: number; h: number }, frame: { width?: number; height?: number }) {
  return lengthOfBox(...roughSizeCm(box, frame));
}

/** Rough width and height of a box in cm, when the container size cannot be used. */
export function roughSizeCm(box: { w: number; h: number }, frame: { width?: number; height?: number }): [number, number] {
  const aspect = frame.width && frame.height ? frame.width / frame.height : 16 / 9;
  const sceneW = aspect > 2.5 ? 1600 : 300;
  return [(box.w / 100) * sceneW, ((box.h / 100) * sceneW) / aspect];
}

/** Same, for a box whose real width and height in cm are known. */
export function lengthOfBox(w: number, h: number) {
  const long = Math.max(w, h);
  const short = Math.min(w, h);
  const length = short * 2 > long ? Math.hypot(w, h) : long;
  return Math.round(length * 10) / 10;
}
