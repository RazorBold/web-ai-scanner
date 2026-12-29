import type { CameraCapture, DefectItem, DefectType, InspectionRecord, InspectionStage, RiskLevel } from '@/types/cdd';
import { SIDES, allDefects } from '@/lib/damage-review';
import { validateIso6346 } from '@/lib/iso6346';
import { centerOnSurface } from '@/lib/surface';

/* Memasangkan scan before dan after dari kontainer yang sama. */

/** Nomor untuk ditampilkan. Kosong hanya kalau pemindai otomatis tidak bisa membacanya. */
export const scanName = (scan: InspectionRecord) => scan.containerId || 'Number not read';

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

/** Scan masuk atau keluar yang paling baru untuk nomor ini. */
export function lastGateScan(containerId: string, all: InspectionRecord[]): InspectionRecord | null {
  const id = plainId({ containerId } as InspectionRecord);
  return all
    .filter((scan) => plainId(scan) === id && scan.stage !== 'In Yard')
    .reduce<InspectionRecord | null>((last, scan) => (!last || isEarlier(last, scan) ? scan : last), null);
}

export interface ContainerTrip {
  /** Scan masuk atau keluar yang terakhir. */
  last: InspectionRecord;
  /** Masih di luar: scan terakhirnya saat keluar. */
  out: boolean;
  /** Scan saat keluar. Kosong kalau kontainernya masuk tanpa pernah discan keluar. */
  exit: InspectionRecord | null;
}

/** Satu baris per kontainer, yang paling baru discan di atas. Nomor yang salah tidak bisa dicocokkan, jadi hanya dihitung. */
export function containerTrips(all: InspectionRecord[]): { trips: ContainerTrip[]; skipped: number } {
  const gate = all.filter((scan) => scan.stage !== 'In Yard');
  const readable = gate.filter((scan) => validateIso6346(scan.containerId).isCheckDigitValid);
  const trips = [...new Set(readable.map(plainId))]
    .map((id) => {
      const last = lastGateScan(id, readable)!;
      const out = last.stage === 'At Exit';
      return { last, out, exit: out ? last : findPreviousScan(last, readable) };
    })
    .sort((a, b) => (Date.parse(b.last.surveyedAt) || 0) - (Date.parse(a.last.surveyedAt) || 0));
  return { trips, skipped: gate.length - readable.length };
}

/** Tahap yang masuk akal: yang terakhir keluar berarti sekarang kembali, selain itu sekarang keluar. */
export const suggestStage = (containerId: string, all: InspectionRecord[]): InspectionStage =>
  validateIso6346(containerId).isCheckDigitValid && lastGateScan(containerId, all)?.stage === 'At Exit' ? 'At Entry' : 'At Exit';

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
/** Batas yang sama, dalam % ukuran sisi kontainer. Lebih ketat, karena tidak terpengaruh letak truknya di foto. */
const SAME_PLACE_ON_SIDE = 10;

function distance(a: DefectItem, b: DefectItem) {
  return Math.hypot(a.bbox.x + a.bbox.w / 2 - b.bbox.x - b.bbox.w / 2, a.bbox.y + a.bbox.h / 2 - b.bbox.y - b.bbox.h / 2);
}

/** Jarak dibagi batasnya, jadi sampai 1 berarti tempat yang sama. Memakai letak di kontainer kalau sudutnya diketahui di kedua foto. */
function gap(before: CameraCapture, b: DefectItem, now: CameraCapture, d: DefectItem) {
  if (!before.corners || !now.corners) return distance(b, d) / SAME_PLACE;
  const [p, q] = [centerOnSurface(b.bbox, before.corners), centerOnSurface(d.bbox, now.corners)];
  return Math.hypot(p[0] - q[0], p[1] - q[1]) / SAME_PLACE_ON_SIDE;
}

/**
 * Saran baru atau lama: kerusakan dianggap lama kalau di foto before ada jenis yang sama
 * di tempat yang kira-kira sama. Pilihan petugas (age) selalu menang.
 */
function markAge(now: CameraCapture, before: CameraCapture | null): DefectItem[] {
  const left = [...(before?.defects ?? [])];
  return now.defects.map((d) => {
    let match = -1;
    let best = Infinity;
    left.forEach((b, i) => {
      if (typeGroup(b.type) !== typeGroup(d.type)) return;
      const far = gap(before!, b, now, d);
      if (far > 1 || far >= best) return;
      best = far;
      match = i;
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
        defects: markAge(captures[side], old?.imageUrl ? old : null),
      };
    }
    return { ...insp, captures, riskLevel: riskOf(insp) };
  });
}

/**
 * Scan yang belum disetujui, terbaru dulu. Supervisor melihat semuanya, yang lain hanya scan miliknya
 * dan scan otomatis, yang boleh dibetulkan semua petugas.
 */
export function approvalQueue(scans: InspectionRecord[], user: { id: string; supervisor: boolean } | null | undefined) {
  const mine = scans
    .filter((s) => s.status !== 'Approved' && (user?.supervisor || s.automatic || s.capturedById === user?.id))
    .sort((a, b) => (Date.parse(b.surveyedAt) || 0) - (Date.parse(a.surveyedAt) || 0));
  const waiting = mine.filter((s) => s.status === 'To Be Reviewed');
  return {
    waiting,
    /** Menunggu juga, tetapi nomornya harus dibetulkan dulu sebelum bisa disetujui. */
    unread: waiting.filter((s) => !validateIso6346(s.containerId).isCheckDigitValid),
    flagged: mine.filter((s) => s.status === 'Flagged'),
  };
}
