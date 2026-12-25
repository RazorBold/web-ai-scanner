import type { DefectItem, SeverityLevel } from '@/types/cdd';
import { SEVERITY_ORDER, defectLabel } from '@/lib/damage-review';

/** Area limits in cm² from the business rules; the same numbers are in the Damage API's config.yaml. */
export const DENT_MODERATE_CM2 = 600;
export const DENT_MAJOR_CM2 = 2500;
/** An estimated depth from here up makes a dent one level worse. PLACEHOLDER, same as deep_mm in config.yaml. */
export const DENT_DEEP_MM = 35;

export function dentSeverity(areaCm2: number, depthEstMm = 0): SeverityLevel {
  const level = areaCm2 >= DENT_MAJOR_CM2 ? 3 : areaCm2 >= DENT_MODERATE_CM2 ? 2 : 1;
  return SEVERITY_ORDER[Math.min(3, level + (depthEstMm >= DENT_DEEP_MM ? 1 : 0))];
}

/**
 * Sets size, estimated depth and severity of a dent the model found. Runs again when the
 * container size is corrected, but leaves a severity that a person chose.
 */
export function gradeDent(d: DefectItem, size: { areaCm2: number; lengthCm: number; shortCm: number }): DefectItem {
  if (d.type !== 'DENT' || d.depthRelief === undefined) return d;
  const depthEstMm = Math.round(d.depthRelief * size.shortCm * 10);
  const sized = { ...d, areaCm2: size.areaCm2, lengthCm: size.lengthCm, depthEstMm };
  const automatic = !d.areaCm2 || d.severity === dentSeverity(d.areaCm2, d.depthEstMm);
  if (!automatic || d.depthMm != null) return sized;
  const severity = dentSeverity(size.areaCm2, depthEstMm);
  // The label is saved with the finding, so the estimate is still known after a reload.
  const check = d.label.match(/ \(check:.*$/)?.[0] ?? '';
  return { ...sized, severity, label: `${defectLabel('DENT', severity)}, about ${depthEstMm} mm deep${check}` };
}

export function depthFromLabel(label: string | null): number | undefined {
  const mm = label?.match(/about (\d+) mm deep/)?.[1];
  return mm === undefined ? undefined : Number(mm);
}
