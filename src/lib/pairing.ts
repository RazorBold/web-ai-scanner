import type { DefectItem, DefectType, InspectionRecord, RiskLevel, SeverityLevel } from '@/types/cdd';
import { SIDES, allDefects } from '@/lib/damage-review';
import { validateIso6346 } from '@/lib/iso6346';

/* Memasangkan scan before dan after dari kontainer yang sama. */

const plainId = (insp: InspectionRecord) => insp.containerId.replace(/[^A-Za-z0-9]/g, '').toUpperCase();

/** Scan yang lebih lama. Tanpa waktu survei, urutannya tidak diketahui. */
const isEarlier = (a: InspectionRecord, b: InspectionRecord) =>
  Boolean(a.surveyedAt && b.surveyedAt) && Date.parse(a.surveyedAt) < Date.parse(b.surveyedAt);

/**
 * Scan before: scan masuk/keluar terakhir sebelum scan ini, untuk nomor yang sama persis.
 * Tahapnya harus berbeda, supaya scan yang diulang di gerbang yang sama tidak jadi pasangan.
 * Nomor dengan check digit salah tidak dipasangkan, karena bisa jadi milik kontainer lain.
 */
export function findPreviousScan(current: InspectionRecord, all: InspectionRecord[]): InspectionRecord | null {
  if (!validateIso6346(current.containerId).isCheckDigitValid) return null;
  let best: InspectionRecord | null = null;
  for (const other of all) {
    if (other.id === current.id || plainId(other) !== plainId(current)) continue;
    if (other.stage === current.stage || other.stage === 'In Yard' || !isEarlier(other, current)) continue;
    if (!best || isEarlier(best, other)) best = other;
  }
  return best;
}

/** Nomor lain yang hanya beda satu karakter: mungkin kontainer yang sama, tetapi salah baca. */
export function findSimilarNumbers(current: InspectionRecord, all: InspectionRecord[]): string[] {
  const id = plainId(current);
  const found = new Set<string>();
  for (const other of all) {
    const otherId = plainId(other);
    if (otherId.length !== id.length) continue;
    if ([...otherId].filter((c, i) => c !== id[i]).length === 1) found.add(otherId);
  }
  return [...found];
}

// Model menamai penyok sebagai "deformation", jadi keduanya dianggap sejenis
const typeGroup = (type: DefectType) => (type === 'DEFORMATION' ? 'DENT' : type);

/** Jarak titik tengah yang masih dianggap tempat yang sama, dalam % ukuran foto. */
const SAME_PLACE = 15;

function distance(a: DefectItem, b: DefectItem) {
  return Math.hypot(a.bbox.x + a.bbox.w / 2 - b.bbox.x - b.bbox.w / 2, a.bbox.y + a.bbox.h / 2 - b.bbox.y - b.bbox.h / 2);
}

/**
 * Saran baru atau lama: kerusakan dianggap lama kalau di foto before ada jenis yang sama
 * di tempat yang kira-kira sama. Pilihan petugas (age) selalu menang.
 */
function markAge(defects: DefectItem[], before: DefectItem[] | null): DefectItem[] {
  const left = [...(before ?? [])];
  return defects.map((d) => {
    let match = -1;
    left.forEach((b, i) => {
      if (typeGroup(b.type) !== typeGroup(d.type) || distance(b, d) > SAME_PLACE) return;
      if (match < 0 || distance(b, d) < distance(left[match], d)) match = i;
    });
    if (match >= 0) left.splice(match, 1);
    if (d.age) return { ...d, isNewDamage: d.age === 'NEW', ageUnknown: false };
    return { ...d, isNewDamage: before !== null && match < 0, ageUnknown: before === null };
  });
}

function riskOf(insp: InspectionRecord): RiskLevel {
  const defects = allDefects(insp);
  if (defects.some((d) => d.severity === 'MAJOR')) return 'HIGH';
  return defects.length > 0 ? 'MEDIUM' : 'LOW';
}

/** Lengkapi semua scan dengan tanda kerusakan baru dan tingkat risiko. */
export function withComparison(inspections: InspectionRecord[]): InspectionRecord[] {
  return inspections.map((insp) => {
    const before = findPreviousScan(insp, inspections);
    const captures = { ...insp.captures };
    for (const side of SIDES) {
      const old = before?.captures[side];
      captures[side] = {
        ...captures[side],
        defects: markAge(captures[side].defects, old?.imageUrl ? old.defects : null),
      };
    }
    return { ...insp, captures, riskLevel: riskOf(insp) };
  });
}

/**
 * Keparahan dari luas, sesuai dokumen Penjelasan Fitur. Dokumen itu hanya mengatur
 * penyok dan karat, jadi jenis lain tetap minor sampai petugas mengubahnya.
 */
export function severityFromArea(type: DefectType, areaCm2: number): SeverityLevel {
  if (type === 'RUST') return areaCm2 < 800 ? 'SLIGHTLY' : areaCm2 <= 3000 ? 'MODERATE' : 'MAJOR';
  if (typeGroup(type) === 'DENT') return areaCm2 < 600 ? 'MINOR' : areaCm2 <= 2500 ? 'MODERATE' : 'MAJOR';
  return 'MINOR';
}
