import type { CameraCapture, ContainerSide, DefectItem, InspectionRecord, ReviewStatus } from "@/types/cdd";
import { mapIsoCodeMeta } from "@/lib/iso6346";

const SIDES: ContainerSide[] = ["LEFT", "TOP", "RIGHT", "REAR"];

// Bentuk data yang dikirim backend
interface DefectRow {
  id: string;
  marker_number: number;
  type: DefectItem["type"];
  severity: DefectItem["severity"];
  confidence: number | null;
  damage_age: string;
  x: number;
  y: number;
  w: number;
  h: number;
  area_cm2: number;
  length_cm: number | null;
  depth_mm: number | null;
  to_metal: boolean | null;
}

interface InspectionRow {
  id: string;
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
  captures: {
    side: ContainerSide;
    asset_id: string;
    uploaded_at: string;
    width: number;
    height: number;
    defects: DefectRow[];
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
  capturedBy: "", entryDate: "", surveyDate: "", surveyedAt: "",
  ocrConfidence: 0, captures: emptyCaptures(),
};

const formatDate = (value: string | null) =>
  value ? new Date(value).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }) : "";

function toDefect(d: DefectRow, side: ContainerSide): DefectItem {
  const cx = d.x + d.w / 2;
  return {
    id: d.id,
    markerNumber: d.marker_number,
    type: d.type,
    label: `${d.type.replace("_", " ")} - ${d.severity}`,
    severity: d.severity,
    side,
    panelSection: Math.min(6, Math.max(1, Math.ceil(cx / (100 / 6)))),
    areaCm2: d.area_cm2,
    lengthCm: d.length_cm ?? undefined,
    depthMm: d.depth_mm ?? undefined,
    toMetal: d.to_metal ?? undefined,
    confidence: d.confidence ?? 0,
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
      defects: c.defects.map((d) => toDefect(d, c.side)),
    };
  }
  const date = formatDate(row.surveyed_at);
  return {
    ...EMPTY_INSPECTION,
    ...mapIsoCodeMeta(row.iso_code ?? ""),
    id: row.id,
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
    entryDate: date,
    surveyDate: date,
    surveyedAt: row.surveyed_at ?? "",
    captures,
  };
}

// Ambil riwayat scan dari PostgreSQL
export async function fetchInspections(): Promise<InspectionRecord[]> {
  const res = await fetch("/api/data/inspections", { cache: "no-store" });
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
      captures,
    }),
  });
  if (res.status === 422) throw new Error("Data scan ditolak. Periksa nomor kontainer: 4 huruf, 7 angka, dan angka terakhirnya harus cocok (check digit).");
  if (!res.ok) throw new Error(`Scan gagal disimpan (${res.status})`);
  return ((await res.json()) as { id: string }).id;
}
