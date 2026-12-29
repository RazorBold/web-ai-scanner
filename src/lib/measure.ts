import { AreaLimits, ContainerSide, DefectItem, DefectType, MeasureRules, SeverityLevel } from '@/types/cdd';
import { type Corners, sizeOnSurface } from '@/lib/surface';

/**
 * Example price lists, to be replaced with the depot's own tariff in Repair rates.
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

/**
 * Keparahan dari luas, sesuai dokumen Penjelasan Fitur. Dokumen itu hanya mengatur
 * penyok dan karat; jenis lain null, jadi petugas yang menentukan.
 */
export function severityFromArea(type: DefectType, areaCm2: number, limits: AreaLimits): SeverityLevel | null {
  if (type === 'RUST') return areaCm2 < limits.rustModerateCm2 ? 'SLIGHTLY' : areaCm2 <= limits.rustMajorCm2 ? 'MODERATE' : 'MAJOR';
  if (takesDepth(type)) return areaCm2 < limits.dentModerateCm2 ? 'MINOR' : areaCm2 <= limits.dentMajorCm2 ? 'MODERATE' : 'MAJOR';
  return null;
}

/** Panjang luar kontainer dalam cm, dari huruf pertama kode ISO 6346. */
const CONTAINER_LENGTH_CM: Record<string, number> = { '1': 299, '2': 606, '3': 912, '4': 1219, L: 1372, M: 1463 };

export interface Frame {
  width?: number;
  height?: number;
  sceneWidthCm?: number;
  side?: ContainerSide;
  corners?: Corners;
}

/**
 * Ukuran nyata yang terlihat di foto, dalam cm. Kamera CCTV yang sudah dikalibrasi memakai hasil
 * kalibrasinya. Selain itu diperkirakan: foto kamera biasa paling lebar 16:9, jadi foto yang
 * lebih panjang dari 2:1 pasti foto satu sisi penuh, selebar kontainernya. Selain itu dianggap
 * foto dekat selebar 3 meter. Tanpa kode ISO, dipakai ukuran yang paling umum, 40 kaki.
 */
export function sceneSizeCm(frame: Frame, isoCode: string) {
  const aspect = frame.width && frame.height ? frame.width / frame.height : 16 / 9;
  const width = frame.sceneWidthCm ? frame.sceneWidthCm : aspect > 2 ? (CONTAINER_LENGTH_CM[isoCode.trim().charAt(0).toUpperCase()] ?? 1219) : 300;
  return { width, height: width / aspect };
}

type Box = { x: number; y: number; w: number; h: number };

/** Kalibrasi kamera didahulukan, lalu sudut kontainer. Null berarti harus diperkirakan. */
const onSurface = (box: Box, frame: Frame, isoCode: string) =>
  frame.corners && frame.side && !frame.sceneWidthCm ? sizeOnSurface(box, frame.corners, frame.side, isoCode) : null;

/** Rough area of a box drawn on a photo, in cm². */
export function estimateAreaCm2(box: Box, frame: Frame, isoCode: string) {
  const real = onSurface(box, frame, isoCode);
  if (real) return Math.round(real.areaCm2 * 10) / 10;
  const scene = sceneSizeCm(frame, isoCode);
  return Math.round((box.w / 100) * scene.width * (box.h / 100) * scene.height * 10) / 10;
}

/** Length of a box in cm: its longest side, or the diagonal when it is closer to square. */
export function estimateLengthCm(box: Box, frame: Frame, isoCode: string) {
  const real = onSurface(box, frame, isoCode);
  const { width: sceneW, height: sceneH } = sceneSizeCm(frame, isoCode);
  const w = real?.width ?? (box.w / 100) * sceneW;
  const h = real?.height ?? (box.h / 100) * sceneH;
  const long = Math.max(w, h);
  const short = Math.min(w, h);
  const length = short * 2 > long ? Math.hypot(w, h) : long;
  return Math.round(length * 10) / 10;
}
