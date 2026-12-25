import type { AreaLimits, DefectItem, SeverityLevel } from '@/types/cdd';
import { SEVERITY_ORDER } from '@/lib/damage-review';
import { severityFromArea } from '@/lib/measure';

/** An estimated depth from here up makes a dent one level worse. PLACEHOLDER, same as deep_mm in config.yaml. */
export const DENT_DEEP_MM = 35;

/** By area, with the limits from Repair rates, and one level worse when the dent looks deep. */
export function dentSeverity(areaCm2: number, limits: AreaLimits, depthEstMm = 0): SeverityLevel {
  const level = SEVERITY_ORDER.indexOf(severityFromArea('DENT', areaCm2, limits) ?? 'MINOR');
  return SEVERITY_ORDER[Math.min(3, level + (depthEstMm >= DENT_DEEP_MM ? 1 : 0))];
}

/**
 * Sets size, estimated depth and severity of a dent the model found. Runs again when the
 * container size is corrected, but leaves a severity that a person chose.
 */
export function gradeDent(d: DefectItem, size: { areaCm2: number; lengthCm: number; shortCm: number }, limits: AreaLimits): DefectItem {
  if (d.type !== 'DENT' || d.depthRelief === undefined) return d;
  const depthEstMm = Math.round(d.depthRelief * size.shortCm * 10);
  const sized = { ...d, areaCm2: size.areaCm2, lengthCm: size.lengthCm, depthEstMm };
  const automatic = !d.areaCm2 || d.severity === dentSeverity(d.areaCm2, limits, d.depthEstMm);
  if (!automatic || d.depthMm != null) return sized;
  return { ...sized, severity: dentSeverity(size.areaCm2, limits, depthEstMm) };
}
