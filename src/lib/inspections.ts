import { defectLabel } from "@/lib/damage-review";
import type { CameraCapture, ContainerSide, DefectItem, InspectionRecord, LockingBarStatus, ReviewStatus } from "@/types/cdd";
import { mapIsoCodeMeta } from "@/lib/iso6346";
import { estimateLengthCm } from "@/lib/measure";
import { centerOnSurface } from "@/lib/surface";

const SIDES: ContainerSide[] = ["LEFT", "TOP", "RIGHT", "REAR"];

// Bentuk data yang dikirim backend
interface DefectRow {
  id: string;
  marker_number: number;
  type: DefectItem["type"];
  severity: DefectItem["severity"];
  source: string;
  confidence: number | null;
  damage_age: string;
  x: number;
  y: number;
  w: number;
  h: number;
  area_cm2: number;
  estimated_area_cm2: number;
  area_measured: boolean;
  length_cm: number | null;
  depth_mm: number | null;
  to_metal: boolean | null;
  tolerated: boolean | null;
  billable: boolean | null;
}

interface InspectionRow {
  id: string;
  rate_version_id: string;
  container_number: string | null;
  iso_code: string | null;
  trailer_plate: string | null;
  stage: InspectionRecord["stage"];
  source: InspectionRecord["source"];
  status: string;
  seal_status: InspectionRecord["sealStatus"] | null;
  hazmat_status: string | null;
  surveyed_at: string | null;
  gate_name: string;
  captured_by: string;
  captured_by_id: string;
  automatic: boolean;
  reviewed_by: string | null;
  reviewed_at: string | null;
  captures: {
    side: ContainerSide;
    asset_id: string;
    uploaded_at: string;
    width: number;
    height: number;
    defects: DefectRow[];
    scene_width_cm: number | null;
    container_corners: [number, number][] | null;
    locking_bars: { photo_no: number; status: LockingBarStatus; ai_status: LockingBarStatus; curve_percent: number | null }[] | null;
  }[];
}

const STATUS: Record<string, ReviewStatus> = { APPROVED: "Approved", FLAGGED: "Flagged" };

const emptyCapture = (side: ContainerSide): CameraCapture => ({
  side, cameraId: "", timestamp: "", imageUrl: "", width: 0, height: 0, defects: [],
});

const emptyCaptures = () =>
  Object.fromEntries(SIDES.map((s) => [s, emptyCapture(s)])) as InspectionRecord["captures"];

// Dipakai saat belum ada scan sama sekali
export const EMPTY_INSPECTION: InspectionRecord = {
  id: "", reportNumber: "", containerId: "", isoCode: "", capacity: "", containerType: "",
  stage: "At Entry", source: "Mobile Camera", gateName: "", trailerPlate: "",
  hazmatStatus: "N/A", sealStatus: "N/A", riskLevel: "LOW", status: "To Be Reviewed",
  capturedBy: "", capturedById: "", automatic: false, reviewedBy: "", reviewedAt: "", reviewedOn: "", entryDate: "", surveyDate: "", surveyedAt: "",
  ocrConfidence: 0, captures: emptyCaptures(),
};

const formatDate = (value: string | null) =>
  value ? new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "";

function toDefect(d: DefectRow, side: ContainerSide, corners: CameraCapture["corners"]): DefectItem {
  const cx = d.x + d.w / 2;
  const along = corners ? centerOnSurface(d, corners)[0] : cx;
  return {
    id: d.id,
    markerNumber: d.marker_number,
    type: d.type,
    label: defectLabel(d.type, d.severity),
    severity: d.severity,
    side,
    panelSection: Math.min(6, Math.max(1, Math.ceil(along / (100 / 6)))),
    areaCm2: d.area_cm2,
    estimatedAreaCm2: d.estimated_area_cm2,
    areaMeasured: d.area_measured,
    lengthCm: d.length_cm ?? undefined,
    depthMm: d.depth_mm ?? undefined,
    toMetal: d.to_metal ?? undefined,
    confidence: d.confidence ?? 0,
    manual: d.source === "MANUAL",
    review: d.tolerated === null || d.billable === null ? undefined : { tolerated: d.tolerated, billable: d.billable },
    isNewDamage: false, // diisi withComparison setelah dibandingkan dengan scan sebelumnya
    age: d.damage_age === "NEW" || d.damage_age === "EXISTING" ? d.damage_age : undefined,
    bbox: { x: d.x, y: d.y, w: d.w, h: d.h },
    hotspot: { cx, cy: d.y + d.h / 2, r: Math.max(d.w, d.h) / 2, intensity: d.confidence ?? 0 },
  };
}

function toRecord(row: InspectionRow): InspectionRecord {
  const captures = emptyCaptures();
  for (const c of row.captures) {
    captures[c.side] = {
      ...emptyCapture(c.side),
      timestamp: formatDate(c.uploaded_at),
      imageUrl: `/api/data/files/${c.asset_id}`,
      width: c.width,
      height: c.height,
      sceneWidthCm: c.scene_width_cm ?? undefined,
      corners: c.container_corners ?? undefined,
      defects: c.defects.map((d) => toDefect(d, c.side, c.container_corners ?? undefined)),
      lockingBars: c.locking_bars?.map((b) => ({
        photoNo: b.photo_no, status: b.status, aiStatus: b.ai_status, curvePercent: b.curve_percent,
      })),
    };
  }
  const date = formatDate(row.surveyed_at);
  return {
    ...EMPTY_INSPECTION,
    ...mapIsoCodeMeta(row.iso_code ?? ""),
    id: row.id,
    rateVersionId: row.rate_version_id,
    reportNumber: `R${(row.surveyed_at ?? "").replace(/\D/g, "").slice(0, 14)}`,
    containerId: row.container_number ?? "",
    isoCode: row.iso_code ?? "",
    trailerPlate: row.trailer_plate ?? "",
    stage: row.stage,
    source: row.source,
    gateName: row.gate_name,
    hazmatStatus: row.hazmat_status ?? "N/A",
    sealStatus: row.seal_status ?? "N/A",
    status: STATUS[row.status] ?? "To Be Reviewed",
    capturedBy: row.captured_by,
    capturedById: row.captured_by_id,
    automatic: row.automatic,
    reviewedBy: row.reviewed_by ?? "",
    reviewedAt: formatDate(row.reviewed_at),
    reviewedOn: row.reviewed_at ?? "",
    entryDate: date,
    surveyDate: date,
    surveyedAt: row.surveyed_at ?? "",
    captures,
  };
}

// Ambil riwayat scan dari PostgreSQL
/** `headers` diisi penanda latar belakang kalau dimuat otomatis, bukan oleh pengguna. */
export async function fetchInspections(headers?: HeadersInit): Promise<InspectionRecord[]> {
  const res = await fetch("/api/data/inspections", { cache: "no-store", headers });
  if (!res.ok) throw new Error(`Gagal memuat riwayat (${res.status})`);
  return ((await res.json()) as InspectionRow[]).map(toRecord);
}

async function uploadPhoto(imageUrl: string): Promise<string> {
  const form = new FormData();
  form.append("file", await (await fetch(imageUrl)).blob(), "foto");
  const res = await fetch("/api/data/files", { method: "POST", body: form });
  if (!res.ok) throw new Error(`Foto gagal disimpan (${res.status})`);
  return ((await res.json()) as { id: string }).id;
}

// Simpan satu scan: foto dulu, lalu datanya. Hasilnya ID scan di database.
export async function saveInspection(insp: InspectionRecord): Promise<string> {
  const captures = [];
  for (const side of SIDES) {
    const capture = insp.captures[side];
    if (!capture.imageUrl) continue;
    captures.push({
      side,
      asset_id: await uploadPhoto(capture.imageUrl),
      scene_width_cm: insp.source === "Gate CCTV" ? (capture.sceneWidthCm ?? null) : null,
      container_corners: capture.corners ?? null,
      locking_bars: capture.lockingBars?.map((b) => ({
        photo_no: b.photoNo, status: b.status, ai_status: b.aiStatus, curve_percent: b.curvePercent,
      })) ?? null,
      defects: capture.defects
        .filter((d) => d.bbox.w > 0 && d.bbox.h > 0)
        .map((d) => ({
          type: d.type,
          severity: d.severity,
          confidence: Math.min(1, Math.max(0, d.confidence)),
          x: Math.min(99.99, Math.max(0, d.bbox.x)),
          y: Math.min(99.99, Math.max(0, d.bbox.y)),
          w: Math.min(100, d.bbox.w),
          h: Math.min(100, d.bbox.h),
          area_cm2: d.areaCm2,
          length_cm: d.lengthCm ?? null,
        })),
    });
  }

  const isoCode = insp.isoCode.trim().toUpperCase();
  const res = await fetch("/api/data/inspections", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      container_number: insp.containerId.replace(/[^A-Za-z0-9]/g, "").toUpperCase(),
      iso_code: /^[A-Z0-9]{4}$/.test(isoCode) ? isoCode : null,
      trailer_plate: insp.trailerPlate.trim().slice(0, 24) || null,
      stage: insp.stage,
      source: insp.source,
      taken_at: insp.source === "Gate CCTV" && insp.surveyedAt ? insp.surveyedAt : null,
      captures,
    }),
  });
  if (res.status === 422) throw new Error("Data scan ditolak. Periksa nomor kontainer: 4 huruf, 7 angka, dan angka terakhirnya harus cocok (check digit).");
  if (!res.ok) throw new Error(`Scan gagal disimpan (${res.status})`);
  return ((await res.json()) as { id: string }).id;
}

/** Perubahan yang ditolak backend, dengan pesan yang bisa ditampilkan ke petugas. */
export class SaveError extends Error {}

const SAVE_ERROR: Record<number, string> = {
  401: "Your session has ended. Sign in again, then repeat the change.",
  403: "Your account is not allowed to change this scan.",
  404: "That finding or scan no longer exists.",
  409: "This scan is already approved and locked, or someone else changed it.",
  422: "Check the values. The container number needs 4 letters, 7 digits and a matching check digit.",
};

async function send(method: "POST" | "PATCH" | "DELETE", path: string, body?: unknown) {
  let res: Response;
  try {
    res = await fetch(`/api/data/inspections/${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new SaveError("The server could not be reached.");
  }
  if (!res.ok) throw new SaveError(SAVE_ERROR[res.status] ?? `The server returned an error (${res.status}).`);
  return res.json();
}

export const saveNumber = (id: string, number: { container_number?: string; iso_code?: string | null; trailer_plate?: string | null }) =>
  send("PATCH", id, number);

/** Simpan sebagian perubahan satu kerusakan. Ukuran yang dikosongkan dikirim sebagai null. */
export function saveDefect(id: string, defectId: string, patch: Partial<DefectItem>) {
  const body: Record<string, unknown> = {};
  if (patch.type) body.type = patch.type;
  if (patch.severity) body.severity = patch.severity;
  if (patch.age) body.damage_age = patch.age;
  if ("areaMeasured" in patch) body.area_cm2 = patch.areaMeasured ? patch.areaCm2 : null;
  if ("lengthCm" in patch) body.length_cm = patch.lengthCm ?? null;
  if ("depthMm" in patch) body.depth_mm = patch.depthMm ?? null;
  if ("toMetal" in patch) body.to_metal = patch.toMetal ?? null;
  if ("review" in patch) body.review = patch.review ?? null;
  return send("PATCH", `${id}/defects/${defectId}`, body);
}

/** Simpan kotak yang digambar petugas. Hasilnya ID dan nomor marker dari database. */
export async function saveMarker(id: string, d: DefectItem, capture: CameraCapture, isoCode: string): Promise<Pick<DefectItem, "id" | "markerNumber">> {
  const saved = (await send("POST", `${id}/defects`, {
    side: d.side,
    type: d.type,
    severity: d.severity,
    damage_age: d.isNewDamage ? "NEW" : "EXISTING",
    ...d.bbox,
    area_cm2: d.areaCm2,
    length_cm: d.lengthCm ?? null,
    // Angka yang sama dengan perkiraan dari kotak berarti petugas tidak mengukurnya
    measured_length: d.lengthCm !== undefined && d.lengthCm !== estimateLengthCm(d.bbox, capture, isoCode),
    depth_mm: d.depthMm ?? null,
    to_metal: d.toMetal ?? null,
  })) as { id: string; marker_number: number };
  return { id: saved.id, markerNumber: saved.marker_number };
}

export const removeDefect = (id: string, defectId: string) => send("DELETE", `${id}/defects/${defectId}`);

/** Hanya admin, termasuk untuk scan yang sudah disetujui. */
export const removeInspection = (id: string) => send("DELETE", id);

/** Setujui atau tandai scan. Saran yang belum diputuskan ikut dikirim supaya tersimpan apa adanya. */
export const saveStatus = (id: string, status: ReviewStatus, undecided: DefectItem[]) =>
  send("POST", `${id}/status`, {
    status: status === "Approved" ? "APPROVED" : "FLAGGED",
    decisions: undecided.map((d) => ({ defect_id: d.id, damage_age: d.age ?? null, ...d.review })),
  });
