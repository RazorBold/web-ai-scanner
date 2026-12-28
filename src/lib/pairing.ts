import type { CameraCapture, DefectItem, DefectType, InspectionRecord, RiskLevel } from '@/types/cdd';
import type { Session } from '@/lib/auth';
import { SIDES, allDefects } from '@/lib/damage-review';
import { validateIso6346 } from '@/lib/iso6346';
import { overlapOnSide, rustPanelAge } from '@/lib/rust';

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
 * di tempat yang kira-kira sama. Kalau sudut kontainer ditandai di kedua foto, letaknya dicocokkan
 * di permukaan kontainer. Karat satu panel dibandingkan dari persentasenya. Pilihan petugas (age) selalu menang.
 */
function markAge(now: CameraCapture, before: CameraCapture | null): DefectItem[] {
  const left = [...(before?.defects ?? [])];
  /** Makin kecil makin cocok; null berarti bukan kerusakan yang sama. */
  const gap = (b: DefectItem, d: DefectItem) => {
    if (typeGroup(b.type) !== typeGroup(d.type) || Boolean(b.rustPanel) !== Boolean(d.rustPanel)) return null;
    const share = overlapOnSide(before!, b, now, d);
    if (share !== null) return share > 0 ? 1 - share : null;
    return distance(b, d) <= SAME_PLACE ? distance(b, d) : null;
  };
  return now.defects.map((d) => {
    let match = -1;
    let best = Infinity;
    left.forEach((b, i) => {
      const g = gap(b, d);
      if (g === null || g >= best) return;
      best = g;
      match = i;
    });
    if (match >= 0) left.splice(match, 1);
    if (d.age) return { ...d, isNewDamage: d.age === 'NEW', ageUnknown: false };
    const panel = before && rustPanelAge(d, before, now);
    if (panel) return { ...d, isNewDamage: panel.isNew, ageUnknown: false, ageNote: panel.note };
    // Scan lama hanya punya bercak karat tanpa persentase per panel, jadi belum bisa dipastikan
    const unclear = d.rustPanel && match < 0 && Boolean(before?.defects.some((b) => b.type === 'RUST' && !b.rustPanel));
    const ageUnknown = before === null || unclear;
    return { ...d, isNewDamage: !ageUnknown && match < 0, ageUnknown };
  });
}

function riskOf(insp: InspectionRecord): RiskLevel {
  const defects = allDefects(insp);
  if (defects.some((d) => d.severity === 'MAJOR' && !d.unconfirmed)) return 'HIGH';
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

/** Boleh membetulkan scan ini, sama dengan lock_inspection_grant di database. */
export const canCorrect = (scan: InspectionRecord, user: Session | null | undefined) =>
  Boolean(user?.roles.some((r) => r !== 'Admin') && (user.supervisor || scan.automatic || scan.capturedById === user.id));

/**
 * Scan yang belum disetujui, terlama dulu. Supervisor melihat semuanya, yang lain hanya scan miliknya
 * dan scan otomatis, yang boleh dibetulkan semua petugas.
 */
export function approvalQueue(scans: InspectionRecord[], user: { id: string; supervisor: boolean } | null | undefined) {
  const mine = scans
    .filter((s) => s.status !== 'Approved' && (user?.supervisor || s.automatic || s.capturedById === user?.id))
    .sort((a, b) => (Date.parse(a.surveyedAt) || 0) - (Date.parse(b.surveyedAt) || 0));
  const waiting = mine.filter((s) => s.status === 'To Be Reviewed');
  return {
    waiting,
    /** Menunggu juga, tetapi nomornya harus dibetulkan dulu sebelum bisa disetujui. */
    unread: waiting.filter((s) => !validateIso6346(s.containerId).isCheckDigitValid),
    flagged: mine.filter((s) => s.status === 'Flagged'),
  };
}
