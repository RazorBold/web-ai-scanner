"use client";

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import {
	Loader2,
	ScanLine,
	Upload,
	CheckCircle2,
	AlertCircle,
} from "lucide-react";

import { useScanner } from "@/context/ScannerContext";
import { useSession } from "@/lib/auth";
import type {
	AreaLimits,
	CameraCapture,
	CaptureSource,
	ContainerSide,
	DefectItem,
	DefectType,
	InspectionRecord,
	InspectionStage,
	LockingBar,
	LockingBarStatus,
} from "@/types/cdd";

import { ContainerCorners } from "@/components/ContainerCorners";
import { ImageFrame } from "@/components/ImageFrame";
import { VideoPicker } from "@/components/VideoPicker";
import { getShots, setShots, subscribeShots, type CameraInfo, type Shots } from "@/lib/cameras";
import { mapIsoCodeMeta, validateIso6346 } from "@/lib/iso6346";
import { BAR_STATUS, toLockingBars, type DetectedBar } from "@/lib/locking-bars";
import { estimateAreaCm2, severityFromArea } from "@/lib/measure";
import { type Corners, type Point, cornersFromAi } from "@/lib/surface";
import { typeWord } from "@/lib/damage-review";
import { EMPTY_INSPECTION } from "@/lib/inspections";
import { findPreviousScan, lastGateScan, suggestStage } from "@/lib/pairing";
import { ContainerMark, Notice, PageHeader, btn, field, fieldInline, panel } from "@/components/ui";

/* ================================================================== */
/* 1. Konfigurasi                                                      */
/* ================================================================== */

const OCR_API_URL = "/api/ai";
const DAMAGE_API_URL = "/api/ai";
const REQUEST_TIMEOUT_MS = 120_000;

// OCR juga memeriksa tiang pintu, yang hanya ada di sisi belakang.
const SIDE_ANALYSIS: Record<ContainerSide, { ocr: boolean; damage: boolean }> =
	{
		REAR: { ocr: true, damage: true },
		LEFT: { ocr: false, damage: true },
		RIGHT: { ocr: false, damage: true },
		TOP: { ocr: false, damage: true },
	};

const SIDES: ContainerSide[] = ["LEFT", "RIGHT", "TOP", "REAR"];
const SIDE_LABEL: Record<ContainerSide, string> = { LEFT: "Left side", RIGHT: "Right side", TOP: "Roof", REAR: "Rear end" };

const CAMERA_ID_BY_SOURCE: Record<CaptureSource, string> = {
	"Mobile Camera": "Handheld",
	"Batch Upload": "Batch upload",
	"Gate CCTV": "Gate CCTV",
	"Gantry Portal": "Gantry portal",
};

const GATE_NAME_BY_SOURCE: Record<CaptureSource, string> = {
	"Mobile Camera": "Yard inspection bay",
	"Batch Upload": "Batch audit queue",
	"Gate CCTV": "Gate CCTV lane",
	"Gantry Portal": "Gantry portal lane",
};

const CLASS_TO_DEFECT = new Map<string, DefectType>([
	["deformation", "DEFORMATION"],
	["rust", "RUST"],
	["dent", "DENT"],
	["scratch", "SCRATCH"],
	["crack", "CRACK"],
	["hole", "HOLE"],
	["stain", "STAIN"],
	["seal", "SEAL_ANOMALY"],
	["seal_anomaly", "SEAL_ANOMALY"],
]);

const PANEL_COUNT = 6;

/* ================================================================== */
/* 2. Tipe                                                             */
/* ================================================================== */

type LockingBarResult = { status: LockingBarStatus; bars: DetectedBar[] };

type ScanResult = {
	ok: boolean;
	status: string;
	container_number: string | null;
	container_id: string | null;
	id_valid: boolean;
	iso_code: string | null;
	iso_desc: string | null;
	trailer_plate: string | null;
	plate_state: "read" | "unclear" | "absent";
	locking_bar: LockingBarResult | null;
	confidence: { id: number; tipe: number; plat: number };
	catatan: string;
	cahaya: string;
	waktu: string;
	waktu_proses_ms: number;
	annotated_image: string;
};

type DamageDetection = {
	class_name: string;
	confidence: number;
	x1: number;
	y1: number;
	x2: number;
	y2: number;
	image_width: number;
	image_height: number;
};

type DamageResult = {
	success: boolean;
	model: string;
	image_width: number;
	image_height: number;
	total_detections: number;
	detections: DamageDetection[];
	annotated_image: string;
	/** Bagian foto yang dianggap kontainer. */
	region?: { source: string; corners: Point[] };
};

type ServiceOutcome<T> =
	| { status: "done"; data: T }
	| { status: "failed"; error: string }
	| { status: "skipped" };

type UploadedPhoto = { file: File; url: string; width: number; height: number };

type PendingAnalysis = {
	capture: CameraCapture;
	id: string;
	now: Date;
};

/* ================================================================== */
/* 3. Panggilan API                                                    */
/* ================================================================== */

async function postImage<T>(
	baseUrl: string,
	path: string,
	file: File,
	serviceName: string,
	camera?: CameraInfo,
	side?: ContainerSide,
	corners?: string,
): Promise<T> {
	const body = new FormData();
	body.append("file", file);
	if (side) body.append("side", side); // di sisi belakang yang diperiksa hanya pintunya
	if (corners) body.append("corners", corners);
	if (camera) body.append("camera", camera.id); // supaya gambarnya diolah sesuai cuaca kamera itu

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

	try {
		const response = await fetch(`${baseUrl}${path}`, {
			method: "POST",
			body,
			signal: controller.signal,
		});

		if (!response.ok) {
			const detail = (await response.text()).slice(0, 180);
			throw new Error(
				`${serviceName} ${response.status}${detail ? `: ${detail}` : ""}`,
			);
		}

		return (await response.json()) as T;
	} catch (error) {
		if (error instanceof DOMException && error.name === "AbortError") {
			throw new Error(
				`${serviceName} did not answer within ${REQUEST_TIMEOUT_MS / 1000} seconds`,
			);
		}
		throw error;
	} finally {
		clearTimeout(timer);
	}
}

async function runService<T>(
	enabled: boolean,
	task: () => Promise<T>,
): Promise<ServiceOutcome<T>> {
	if (!enabled) return { status: "skipped" };

	try {
		return { status: "done", data: await task() };
	} catch (error) {
		return {
			status: "failed",
			error:
				error instanceof Error ? error.message : "Something went wrong",
		};
	}
}

/* ================================================================== */
/* 4. Fungsi bantu                                                     */
/* ================================================================== */

const clamp = (value: number, min: number, max: number) =>
	Math.min(max, Math.max(min, value));

function toImageUrl(value: string | null | undefined): string | null {
	if (!value) return null;
	if (/^(data:|https?:|blob:)/.test(value)) return value;

	const mime = value.startsWith("iVBOR") ? "image/png" : "image/jpeg";
	return `data:${mime};base64,${value}`;
}

function mapDamageType(className: string): DefectType | null {
	return CLASS_TO_DEFECT.get(className.toLowerCase().trim()) ?? null;
}

function convertDetectionsToDefects(
	detections: DamageDetection[],
	imageWidth: number,
	imageHeight: number,
	side: ContainerSide,
	inspectionId: string,
	isoCode: string,
	limits: AreaLimits,
	sceneWidthCm?: number,
	corners?: Corners,
): DefectItem[] {
	if (imageWidth <= 0 || imageHeight <= 0) return [];

	const defects: DefectItem[] = [];

	for (const detection of detections) {
		// Batas skornya diatur di config.yaml milik damage-ocr, tidak disaring lagi di sini
		const type = mapDamageType(detection.class_name);
		if (!type) continue;

		const x1 = clamp(detection.x1, 0, imageWidth);
		const y1 = clamp(detection.y1, 0, imageHeight);
		const x2 = clamp(detection.x2, 0, imageWidth);
		const y2 = clamp(detection.y2, 0, imageHeight);

		if (x2 - x1 <= 0 || y2 - y1 <= 0) continue;

		const x = (x1 / imageWidth) * 100;
		const y = (y1 / imageHeight) * 100;
		const w = ((x2 - x1) / imageWidth) * 100;
		const h = ((y2 - y1) / imageHeight) * 100;
		const centerX = x + w / 2;
		const centerY = y + h / 2;
		const confidence = clamp(Number(detection.confidence) || 0, 0, 1);
		const markerNumber = defects.length + 1;
		const areaCm2 = estimateAreaCm2(
			{ x, y, w, h },
			{ width: imageWidth, height: imageHeight, sceneWidthCm, side, corners },
			isoCode,
		);

		defects.push({
			id: `${inspectionId}-ai-${markerNumber}`,
			markerNumber,
			type,
			label: typeWord(type),
			severity: severityFromArea(type, areaCm2, limits) ?? "MINOR",
			side,
			panelSection: clamp(
				Math.floor(centerX / (100 / PANEL_COUNT)) + 1,
				1,
				PANEL_COUNT,
			),
			areaCm2,
			confidence,
			isNewDamage: false,
			bbox: { x, y, w, h },
			hotspot: {
				cx: centerX,
				cy: centerY,
				r: clamp(Math.max(w, h) / 2, 2, 20),
				intensity: confidence,
			},
		});
	}

	return defects;
}

/** Hitung ulang luasnya dengan kode ISO terakhir, karena kodenya bisa dibetulkan setelah foto dianalisis. */
function resize(capture: CameraCapture, isoCode: string, limits: AreaLimits): CameraCapture {
	return {
		...capture,
		defects: capture.defects.map((d) => {
			const areaCm2 = estimateAreaCm2(d.bbox, capture, isoCode);
			return { ...d, areaCm2, severity: severityFromArea(d.type, areaCm2, limits) ?? d.severity };
		}),
	};
}

const emptyCapture = (
	side: ContainerSide,
	cameraId: string,
	timestamp: string,
): CameraCapture => ({
	side,
	cameraId,
	timestamp,
	imageUrl: "",
	width: 0,
	height: 0,
	defects: [],
});

const formatDateTime = (date: Date) =>
	date.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

/* ================================================================== */
/* 5. Komponen kecil                                                   */
/* ================================================================== */

function OcrResultCard({ result }: { result: ScanResult }) {
	const { status, confidence, waktu_proses_ms } = result;
	// `ok` hanya berarti fotonya selesai diproses, bukan nomornya terbaca benar
	const good = result.ok && Boolean(result.container_id) && result.id_valid;
	const plateMissing =
		result.plate_state === "absent" ? "Not visible" : "Not readable";
	const rows = [
		{
			label: "Container number",
			value: result.container_id ?? "Not readable",
			note: result.container_id && !result.id_valid ? "check digit problem" : "",
		},
		{
			label: "Type",
			value: result.iso_desc || result.iso_code || "Not readable",
			note: "",
		},
		{
			label: "Trailer plate",
			value: result.trailer_plate || plateMissing,
			note:
				result.trailer_plate && result.plate_state === "unclear"
					? "not clear, check it"
					: "",
		},
	];

	return (
		<div
			className={`rounded-lg border p-3 text-sm ${
				good
					? "border-ok/40 bg-ok/5 text-ok"
					: "border-signal/40 bg-signal/5 text-signal-700"
			}`}>
			<div className='flex items-center gap-2 mb-1'>
				{good ? (
					<CheckCircle2 className='w-4 h-4' />
				) : (
					<AlertCircle className='w-4 h-4' />
				)}
				<span><b>OCR result:</b> {status}</span>
			</div>
			<dl className='my-2 space-y-1 text-ink'>
				{rows.map((row) => (
					<div key={row.label} className='flex flex-wrap gap-x-2'>
						<dt className='text-ink-3'>{row.label}:</dt>
						<dd className='font-semibold'>
							{row.value}
							{row.note && (
								<span className='font-normal text-signal-700'>
									{" "}
									({row.note})
								</span>
							)}
						</dd>
					</div>
				))}
			</dl>
			{result.catatan && (
				<p className='text-xs text-ink-2 mb-1'>Note: {result.catatan}</p>
			)}
			<div className='text-xs opacity-80'>
				Confidence: number {Math.round(confidence.id * 100)}%, type {Math.round(confidence.tipe * 100)}%, plate{" "}
				{Math.round(confidence.plat * 100)}%. Took {(waktu_proses_ms / 1000).toFixed(1)} s.
			</div>
			<div className='text-xs opacity-80 mt-1'>
				Check the fields and correct them before saving.
			</div>
		</div>
	);
}

function DamageResultCard({
	result,
	mappedCount,
}: {
	result: DamageResult;
	mappedCount: number;
}) {
	return (
		<div className='rounded-lg border border-ok/40 bg-ok/5 text-ok p-3 text-sm'>
			<div className='flex items-center gap-2 mb-1'>
				<CheckCircle2 className='w-4 h-4' />
				<b>Damage detection result</b>
			</div>
			<div className='text-xs'>
				Model {result.model}. {result.total_detections} detected, {mappedCount} certain enough to keep.
			</div>
		</div>
	);
}

function LockingBarCard({
	bars,
	reasons,
	onChange,
}: {
	bars: LockingBar[];
	/** Alasan dari model, menurut nomor di foto. */
	reasons: Map<number, string>;
	onChange: (bars: LockingBar[]) => void;
}) {
	return (
		<div className='rounded-lg border border-line-strong bg-yard p-3 text-sm text-ink space-y-2'>
			<b className='block'>Door locking bars, from the left</b>

			{bars.length === 0 ? (
				<p>No locking bar found in this photo. Check it manually.</p>
			) : (
				<ul className='space-y-2'>
					{bars.map((bar, i) => (
						<li key={bar.photoNo} className='flex flex-wrap items-center gap-x-2 gap-y-1'>
							<span>
								Bar {i + 1}{" "}
								<span className='text-ink-3'>(no. {bar.photoNo} on the photo)</span>
							</span>
							<select
								aria-label={`Condition of bar ${i + 1}`}
								value={bar.status}
								onChange={(e) =>
									onChange(
										bars.map((b) =>
											b === bar
												? { ...b, status: e.target.value as LockingBarStatus }
												: b,
										),
									)
								}
								className={`${fieldInline} h-8 font-semibold ${BAR_STATUS[bar.status].className}`}>
								{Object.entries(BAR_STATUS).map(([status, { label }]) => (
									<option key={status} value={status}>
										{label}
									</option>
								))}
							</select>
							<span className='text-ink-3'>
								{[
									bar.curvePercent !== null &&
										`curve ${bar.curvePercent.toFixed(1)}%`,
									reasons.get(bar.photoNo),
								]
									.filter(Boolean)
									.join(", ")}
							</span>
						</li>
					))}
				</ul>
			)}

			<p className='text-xs text-ink-3'>
				The model can miss bent bars. Look at each one and correct it here before
				saving. The result is stored as proof.
			</p>
		</div>
	);
}

/* ================================================================== */
/* 6. Halaman                                                          */
/* ================================================================== */

export default function UploadPhotosPage() {
	// Gambar yang baru diambil dari halaman CCTV memulai pemeriksaan baru
	const shots = useSyncExternalStore(subscribeShots, getShots, () => null);
	return <UploadForm key={shots?.key ?? 0} shots={shots} />;
}

/** Memberi tahu dengan scan mana kontainer ini akan dibandingkan, sebelum disimpan. */
function describePair(containerId: string, stage: InspectionStage, all: InspectionRecord[]): string | null {
	if (stage === "In Yard" || !validateIso6346(containerId).isCheckDigitValid) return null;
	const last = lastGateScan(containerId, all);
	if (last?.stage === stage) {
		return `This container was already scanned ${stage.toLowerCase()} on ${last.surveyDate}. Check that the stage is right.`;
	}
	const before = findPreviousScan({ ...EMPTY_INSPECTION, containerId, stage, surveyedAt: "9999-12-31T00:00:00Z" }, all);
	if (before) return `Will be compared with the scan ${before.stage.toLowerCase()} on ${before.surveyDate}.`;
	return stage === "At Exit"
		? "First scan of this container. It becomes the before photo for when it returns."
		: "This container has no scan at exit, so nobody can tell which damage is new. If it is leaving now, choose At exit.";
}

function UploadForm({ shots }: { shots: Shots | null }) {
	const router = useRouter();
	const { addInspection, setActiveSide, rateCard, inspections, cameras } = useScanner();
	const accountName = useSession()?.name ?? "";

	// Form — TIDAK direset saat ganti sisi, hanya saat pindah halaman
	const [containerId, setContainerId] = useState("");
	const [isoCode, setIsoCode] = useState("");
	// Selama petugas belum memilih, tahapnya mengikuti scan terakhir kontainer itu
	const [chosenStage, setStage] = useState<InspectionStage | null>(null);
	const stage = chosenStage ?? suggestStage(containerId, inspections);
	const [source, setSource] = useState<CaptureSource>(shots ? "Gate CCTV" : "Mobile Camera");
	const [side, setSide] = useState<ContainerSide>(
		SIDES.find((s) => s === "REAR" && shots?.photos[s]) ??
			SIDES.find((s) => shots?.photos[s]) ??
			"REAR",
	);
	const [trailerPlate, setTrailerPlate] = useState("");

	// Foto unggahan
	const [photo, setPhoto] = useState<UploadedPhoto | null>(null);
	// Video uji coba. Tetap terpasang setelah satu sisi disimpan, supaya sisi berikutnya bisa diambil dari video yang sama
	const [video, setVideo] = useState<{ file: File; url: string; time: number } | null>(null);

	// Status dan hasil analisis
	const [scanning, setScanning] = useState(false);
	const [saving, setSaving] = useState(false);
	const [saveError, setSaveError] = useState("");
	const [ocr, setOcr] = useState<ScanResult | null>(null);
	const [damage, setDamage] = useState<DamageResult | null>(null);
	const [bars, setBars] = useState<LockingBar[] | null>(null);
	const [ocrError, setOcrError] = useState<string | null>(null);
	const [damageError, setDamageError] = useState<string | null>(null);

	// Alur dua langkah: analyse -> (koreksi manual) -> save side
	const [analyzed, setAnalyzed] = useState(false);
	const [pending, setPending] = useState<PendingAnalysis | null>(null);
	// Sudut kontainer yang ditandai petugas (% foto). Kosong berarti dicari AI sendiri
	const [corners, setCorners] = useState<Corners | null>(null);
	const [marking, setMarking] = useState(false);

	// Multi-capture inspection: track sisi yang sudah di-scan
	const [completedSides, setCompletedSides] = useState<Set<ContainerSide>>(
		new Set(),
	);
	const [allCaptures, setAllCaptures] = useState<
		Partial<Record<ContainerSide, CameraCapture>>
	>({});

	// Diisi saat scan PERTAMA (di dalam event handler)
	const [inspectionId, setInspectionId] = useState<string | null>(null);
	const [inspectionStartedAt, setInspectionStartedAt] = useState<Date | null>(
		null,
	);

	const isoCheck = useMemo(() => validateIso6346(containerId), [containerId]);
	const pairNote = useMemo(() => describePair(containerId, stage, inspections), [containerId, stage, inspections]);
	const isoMeta = useMemo(() => mapIsoCodeMeta(isoCode), [isoCode]);

	const mappedCount = useMemo(
		() =>
			damage
				? (damage.detections ?? []).filter((d) => mapDamageType(d.class_name)).length
				: 0,
		[damage],
	);

	const allSidesCompleted = SIDES.every((s) => completedSides.has(s));

	const clearResults = () => {
		setOcr(null);
		setBars(null);
		setDamage(null);
		setOcrError(null);
		setDamageError(null);
	};

	/**
	 * Reset HANYA hasil analisis dan foto. Field containerId/isoCode/trailerPlate
	 * TIDAK direset — harus persist saat user pindah sisi.
	 */
	const resetPhotoAndAnalysis = () => {
		if (photo) URL.revokeObjectURL(photo.url);
		setPhoto(null);
		setCorners(null);
		setMarking(false);
		clearResults();
		setAnalyzed(false);
		setPending(null);
	};

	/* ---------------- Pilih foto ---------------- */

	const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		e.target.value = ""; // supaya file yang sama bisa dipilih lagi
		if (!file) return;

		if (file.type.startsWith("video/")) {
			resetPhotoAndAnalysis();
			if (video) URL.revokeObjectURL(video.url);
			setVideo({ file, url: URL.createObjectURL(file), time: 0 });
			return;
		}

		if (!file.type.startsWith("image/")) {
			setOcrError("Choose a picture (JPG, PNG or WEBP) or a video (MP4, WEBM or MOV).");
			return;
		}

		const url = URL.createObjectURL(file);
		const probe = new Image();

		probe.onload = () => {
			resetPhotoAndAnalysis();
			setPhoto({
				file,
				url,
				width: probe.naturalWidth,
				height: probe.naturalHeight,
			});
		};

		probe.onerror = () => {
			URL.revokeObjectURL(url);
			setOcrError("This picture could not be read. Try another file.");
		};

		probe.src = url;
	};

	/** Pakai satu gambar dari video, lalu langsung diperiksa. */
	const analyseVideoPicture = async (file: File, time: number) => {
		setVideo((v) => v && { ...v, time });
		const { width, height } = await createImageBitmap(file);
		const next = { file, url: URL.createObjectURL(file), width, height };
		setPhoto(next);
		await analyse(next, side);
	};

	/* ---------------- Langkah 1: Analisis foto ---------------- */

	const handleRunScan = (e: React.FormEvent) => {
		e.preventDefault();

		if (analyzed) {
			// Tombol sudah berubah jadi "Save this side"
			handleSaveSide();
			return;
		}

		if (!photo) {
			setOcrError(video ? "Choose a picture from the video first." : "Choose a photo or video first.");
			return;
		}

		void analyse(photo, side, corners);
	};

	/** Tandai sudutnya sendiri, mulai dari sudut yang ditemukan AI. Setelah itu fotonya diperiksa ulang. */
	const markCorners = () => {
		setCorners(corners ?? pending?.capture.corners ?? null);
		setMarking(true);
		clearResults();
		setAnalyzed(false);
		setPending(null);
	};

	const analyse = async (photo: UploadedPhoto, side: ContainerSide, marked: Corners | null = null) => {
		// Validasi sesuai sisi.
		// REAR (punya OCR): nomor/ISO/plat BOLEH kosong, OCR yang mengisi.
		// LEFT/RIGHT/TOP (tanpa OCR): WAJIB ada nilai di field.
		//   Nilai ini biasanya sudah terisi otomatis dari hasil scan REAR sebelumnya.
		if (!SIDE_ANALYSIS[side].ocr) {
			if (!containerId.trim()) {
				setOcrError(
					"Fill in the container number first. Analysing the rear end fills it in by itself.",
				);
				return;
			}
			if (!isoCode.trim()) {
				setOcrError("Fill in the ISO code first, for example 22G1.");
				return;
			}
		}

		setScanning(true);
		setMarking(false);
		clearResults();

		const now = new Date();
		// ID dibuat saat scan pertama, lalu dipakai untuk semua sisi
		const id = inspectionId ?? `insp-${now.getTime()}`;
		if (!inspectionId) {
			setInspectionId(id);
			setInspectionStartedAt(shots?.takenAt ?? now);
		}

		const timestamp = now.toISOString().replace("T", " ").slice(0, 19);
		const cameraId = CAMERA_ID_BY_SOURCE[source];
		const plan = SIDE_ANALYSIS[side];
		// Setelan kamera hanya berlaku untuk gambar CCTV, bukan foto yang dipilih sendiri
		const fromCctv = shots !== null && photo.file === shots.photos[side];
		const camera = fromCctv ? cameras?.cameras.find((c) => c.id === side.toLowerCase()) : undefined;
		// Sudut yang ditandai orang lebih tepat daripada kalibrasi, karena mengikuti letak kontainernya
		const sceneWidthCm = marked ? undefined : (camera?.scene_width_cm ?? undefined);

		try {
			let ocrResult: ScanResult | null = null;

			const [ocrOutcome, damageOutcome] = await Promise.all([
				runService(plan.ocr, () =>
					postImage<ScanResult>(OCR_API_URL, "/scan", photo.file, "OCR API", camera),
				),
				runService(plan.damage, () =>
					postImage<DamageResult>(
						DAMAGE_API_URL,
						"/detect",
						photo.file,
						"Damage API",
						camera,
						side,
						marked ? JSON.stringify(marked.map(([x, y]) => [(x * photo.width) / 100, (y * photo.height) / 100])) : undefined,
					),
				),
			]);

			let defects: DefectItem[] = [];
			let found = marked ?? undefined;

			if (ocrOutcome.status === "done") {
				ocrResult = ocrOutcome.data;
				setOcr(ocrResult);
				setBars(ocrResult.locking_bar && toLockingBars(ocrResult.locking_bar.bars));

				// Auto-fill field dari OCR. Hanya update jika ini sisi REAR.
				if (side === "REAR") {
					if (ocrResult.container_number)
						setContainerId(ocrResult.container_number);
					if (ocrResult.iso_code) setIsoCode(ocrResult.iso_code);
					if (ocrResult.trailer_plate)
						setTrailerPlate(ocrResult.trailer_plate);
				}
			} else if (ocrOutcome.status === "failed") {
				setOcrError(`The container number could not be read. ${ocrOutcome.error}`);
			}

			if (damageOutcome.status === "done") {
				const result = damageOutcome.data;
				setDamage(result);

				if (result.success) {
					found ??= cornersFromAi(result.region, side, result.image_width, result.image_height);
					defects = convertDetectionsToDefects(
						result.detections ?? [],
						result.image_width || photo.width,
						result.image_height || photo.height,
						side,
						id,
						ocrResult?.iso_code || isoCode,
						rateCard.areaLimits,
						sceneWidthCm,
						found,
					);
				} else {
					setDamageError("The damage model could not process this photo.");
				}
			} else if (damageOutcome.status === "failed") {
				setDamageError(`Damage could not be checked. ${damageOutcome.error}`);
			}

			const attempted = [ocrOutcome, damageOutcome].filter(
				(o) => o.status !== "skipped",
			);
			if (
				attempted.length > 0 &&
				attempted.every((o) => o.status === "failed")
			) {
				return;
			}

			let capture: CameraCapture = {
				side,
				cameraId,
				timestamp,
				// Gambar olahan cuaca hanya untuk AI. Yang disimpan sebagai bukti tetap gambar aslinya
				imageUrl: (camera && camera.conditions !== "DAYLIGHT" ? null : toImageUrl(ocrResult?.annotated_image)) ?? photo.url,
				width: photo.width,
				height: photo.height,
				sceneWidthCm,
				corners: found as CameraCapture["corners"],
				defects,
			};

			// Blob URLs mati setelah refresh. Simpan foto upload sebagai data URL.
			if (capture.imageUrl.startsWith("blob:")) {
				const dataUrl = await new Promise<string>((resolve, reject) => {
					const reader = new FileReader();
					reader.onload = () => resolve(String(reader.result));
					reader.onerror = () =>
						reject(reader.error ?? new Error("The photo could not be read"));
					reader.readAsDataURL(photo.file);
				});
				capture = { ...capture, imageUrl: dataUrl };
			}

			setPending({ capture, id, now });
			setAnalyzed(true);
		} catch (error) {
			console.error("Inspection processing error:", error);
			setOcrError(
				error instanceof Error
					? error.message
					: "Something went wrong while analysing the photo.",
			);
		} finally {
			setScanning(false);
		}
	};

	/* ---------------- Langkah 2: Simpan SATU sisi ---------------- */

	const handleSaveSide = () => {
		if (!pending) return;

		const { capture } = pending;

		// Simpan capture sisi ini ke state allCaptures
		setAllCaptures((prev) => ({
			...prev,
			[side]: side === "REAR" && bars ? { ...capture, lockingBars: bars } : capture,
		}));

		// Tandai sisi ini sebagai selesai
		setCompletedSides((prev) => {
			const next = new Set(prev);
			next.add(side);
			return next;
		});

		// Reset state analisis agar user bisa lanjut scan sisi berikutnya
		resetPhotoAndAnalysis();

		// Auto-pindah ke sisi berikutnya yang belum selesai
		const nextSide = SIDES.find((s) => !completedSides.has(s) && s !== side);
		if (nextSide) {
			setSide(nextSide);
			void openShot(nextSide);
		}
	};

	/* ---------------- Gambar dari CCTV ---------------- */

	/** Pasang gambar CCTV untuk satu sisi, lalu langsung diperiksa. */
	const openShot = async (target: ContainerSide) => {
		const file = shots?.photos[target];
		if (!file) return;
		const { width, height } = await createImageBitmap(file);
		const next = { file, url: URL.createObjectURL(file), width, height };
		setPhoto(next);
		await analyse(next, target);
	};

	const opened = useRef(false);
	useEffect(() => {
		if (!shots || opened.current) return;
		opened.current = true;
		void openShot(side);
		// Hanya sekali, saat gambarnya datang
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	const missingSides = shots ? SIDES.filter((s) => !shots.photos[s]) : [];

	/* ---------------- Langkah 3: Finalisasi inspeksi ---------------- */

	const handleFinishInspection = async () => {
		if (saving || !allSidesCompleted || !inspectionId || !inspectionStartedAt) return;

		const now = inspectionStartedAt;
		const dateLabel = formatDateTime(now);
		const gateName = GATE_NAME_BY_SOURCE[source];
		const reportNumber = `R${now.toISOString().replace(/\D/g, "").slice(0, 14)}`;

		const finalIsoCheck = validateIso6346(containerId);
		const finalIsoMeta = mapIsoCodeMeta(isoCode);

		// Nomor salah bisa membuat scan ini dibandingkan dengan kontainer lain
		if (!finalIsoCheck.isCheckDigitValid) {
			setOcrError(
				finalIsoCheck.isValidFormat
					? `The last digit of the container number should be ${finalIsoCheck.expectedCheckDigit}. Compare it with the photo and correct it before saving.`
					: "The container number needs 4 letters and 7 digits.",
			);
			return;
		}

		// Bangun captures lengkap dari semua sisi
		const captures = SIDES.reduce(
			(acc, s) => {
				const capture = allCaptures[s];
				acc[s] = capture
					? resize(capture, isoCode, rateCard.areaLimits)
					: emptyCapture(
						s,
						CAMERA_ID_BY_SOURCE[source],
						now.toISOString().replace("T", " ").slice(0, 19),
					);
				return acc;
			},
			{} as Record<ContainerSide, CameraCapture>,
		);

		const inspection: InspectionRecord = {
			id: inspectionId,
			reportNumber,
			containerId: finalIsoCheck.isValidFormat
				? finalIsoCheck.normalized
				: containerId.toUpperCase(),
			isoCode: isoCode.toUpperCase(),
			capacity: finalIsoMeta.capacity,
			containerType: finalIsoMeta.containerType,
			trailerPlate: trailerPlate.toUpperCase(),
			stage,
			source,
			gateName,
			hazmatStatus: "N/A",
			sealStatus: "N/A",
			riskLevel: "LOW", // dihitung ulang dari kerusakan saat ditampilkan
			status: "To Be Reviewed",
			capturedBy: accountName,
			capturedById: "",
			automatic: false,
			reviewedBy: "",
			reviewedAt: "", reviewedOn: "",
			entryDate: dateLabel,
			surveyDate: dateLabel,
			surveyedAt: now.toISOString(),
			ocrConfidence: ocr?.confidence?.id ?? 0,
			captures,
		};

		setActiveSide(side);
		setSaving(true);
		setSaveError("");
		try {
			// Tunggu sampai benar-benar tersimpan, baru pindah halaman
			await addInspection(inspection);
			setShots(null);
			router.push("/inspection");
		} catch (error) {
			setSaveError(`Not saved. ${error instanceof Error ? error.message : "Something went wrong."}`);
		} finally {
			setSaving(false);
		}
	};

	/* ---------------- Render ---------------- */

	return (
		<div className='space-y-5'>
			<PageHeader
				title='Upload photos'
				description='Test the AI on photos or a video, one side at a time. Start with the rear end: it fills in the container number, ISO code and plate.'
			/>

			{shots && (
				<div className={`${panel} p-4 flex flex-wrap items-center justify-between gap-3`}>
					<p className='text-sm text-ink'>
						<b>Pictures from the gate CCTV</b>, taken {formatDateTime(shots.takenAt)}. Each side is analysed by itself.
						Check the result, then save it.
						{missingSides.length > 0 && (
							<span className='block text-signal-700'>
								No picture from: {missingSides.map((s) => SIDE_LABEL[s].toLowerCase()).join(", ")}. Upload those by hand.
							</span>
						)}
					</p>
					<button type='button' onClick={() => setShots(null)} className={btn.secondary}>
						Discard pictures
					</button>
				</div>
			)}

			{/* Progress checklist */}
			<div className={`${panel} p-4`}>
				<div className='text-sm font-semibold text-ink mb-3'>
					Inspection progress
				</div>
				<div className='grid grid-cols-2 sm:grid-cols-4 gap-2'>
					{SIDES.map((s) => {
						const done = completedSides.has(s);
						const isCurrent = s === side;
						return (
							<div
								key={s}
								className={`rounded-md border p-2 text-sm flex items-center gap-2 ${
									done
										? "border-ok/40 bg-ok/5 text-ok"
										: isCurrent
											? "border-harbor bg-harbor/5 text-harbor"
											: "border-line text-ink-3"
								}`}>
								{done ? (
									<CheckCircle2 className='w-4 h-4 shrink-0' />
								) : (
									<div className='w-4 h-4 rounded-full border-2 border-current shrink-0' />
								)}
								<span className='font-medium'>{SIDE_LABEL[s]}</span>
								{SIDE_ANALYSIS[s].ocr && (
									<span className='text-xs opacity-70 ml-auto'>OCR</span>
								)}
							</div>
						);
					})}
				</div>
			</div>

			<form
				onSubmit={handleRunScan}
				className='grid grid-cols-1 lg:grid-cols-12 gap-5'>
				{/* Kolom kiri: foto */}
				<div className={`lg:col-span-7 ${panel} p-4 space-y-4`}>
					<div>
						<div className='text-sm font-semibold text-ink mb-2'>
							{video && !photo ? "Video" : "Photo preview"}
						</div>
						{photo ? (
							<ImageFrame
								src={toImageUrl(ocr?.annotated_image) ?? photo.url}
								alt={`Photo of the ${SIDE_LABEL[side].toLowerCase()}`}
								width={photo.width}
								height={photo.height}
								rounded='rounded-lg'>
								{marking ? (
									<ContainerCorners area={corners} src={photo.url} onChange={setCorners} />
								) : (
									<ContainerCorners area={corners ?? pending?.capture.corners ?? null} />
								)}
							</ImageFrame>
						) : video ? (
							<VideoPicker
								key={video.url}
								url={video.url}
								name={video.file.name}
								start={video.time}
								sideLabel={SIDE_LABEL[side].toLowerCase()}
								onPick={(file, time) => void analyseVideoPicture(file, time)}
								onUnreadable={() => {
									setVideo(null);
									setOcrError("This browser cannot play the video. Save it as MP4 (H.264) and try again.");
								}}
							/>
						) : (
							<div className='aspect-video bg-yard rounded-lg border-2 border-dashed border-line-strong flex flex-col items-center justify-center gap-3 text-center p-6'>
								<div className='w-16 h-16 rounded-full bg-line flex items-center justify-center'>
									<Upload className='w-8 h-8 text-ink-3' />
								</div>
								<div>
									<div className='text-ink-2 font-medium mb-1'>
										No photo of the {SIDE_LABEL[side].toLowerCase()} yet
									</div>
									<div className='text-sm text-ink-3'>
										Choose one below
									</div>
								</div>
							</div>
						)}
					</div>

					{photo && !scanning && (
						<div className='flex flex-wrap items-center gap-3 text-sm text-ink-2'>
							{marking ? (
								<>
									<button type='button' onClick={() => setCorners(null)} disabled={!corners} className={btn.secondary}>
										Clear corners
									</button>
									<button type='button' onClick={() => { setCorners(null); setMarking(false); }} className={btn.secondary}>
										Let the AI find them
									</button>
									<span className='basis-full'>
										{corners
											? "Drag each corner onto the container, then analyse the photo."
											: "Drag over the container to mark it, then move each corner into place."}
									</span>
								</>
							) : (
								<>
									<button type='button' onClick={markCorners} className={btn.secondary}>
										{corners || pending?.capture.corners ? "Correct container corners" : "Mark container corners"}
									</button>
									<span>
										{corners
											? "Corners marked by you."
											: pending?.capture.corners
												? "Container found by the AI. Correct it if the outline is wrong."
												: pending
													? "Corners not found, so sizes are rough estimates."
													: "Optional. Makes sizes and the comparison more exact."}
									</span>
								</>
							)}
						</div>
					)}

					{video && photo && !scanning && (
						<button type='button' onClick={resetPhotoAndAnalysis} className={btn.secondary}>
							Choose another picture from the video
						</button>
					)}

					<label className='flex items-center gap-4 rounded-lg border-2 border-dashed border-line-strong hover:border-harbor bg-yard p-4 cursor-pointer transition-colors focus-within:border-harbor'>
						<span className='w-10 h-10 rounded-md bg-harbor-50 text-harbor flex items-center justify-center shrink-0'>
							<Upload className='w-5 h-5' />
						</span>
						<span>
							<span className='block font-semibold text-ink'>
								{video ? "Choose another photo or video" : "Choose a photo or video"}
							</span>
							<span className='block text-sm text-ink-3'>
								JPG, PNG, WEBP, MP4, WEBM or MOV. A video stays on this computer; only the pictures you choose are analysed.
							</span>
						</span>
						<input
							type='file'
							accept='image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime'
							onChange={handleFileChange}
							className='sr-only'
						/>
					</label>

					{photo && (
						<div className='text-xs text-ink-3'>
							{photo.file.name}, {photo.width} × {photo.height} px
						</div>
					)}

					{ocr && <OcrResultCard result={ocr} />}
					{damage && (
						<DamageResultCard result={damage} mappedCount={mappedCount} />
					)}
					{ocr?.locking_bar && bars && (
						<LockingBarCard
							bars={bars}
							reasons={new Map(ocr.locking_bar.bars.map((b) => [b.no, b.alasan]))}
							onChange={setBars}
						/>
					)}
					{ocr && !ocr.locking_bar && (
						<Notice>Door locking bars could not be checked. Look at them yourself.</Notice>
					)}
					{ocrError && <Notice tone='error'>{ocrError}</Notice>}
					{damageError && <Notice tone='error'>{damageError}</Notice>}
				</div>

				{/* Kolom kanan: detail inspeksi */}
				<div className={`lg:col-span-5 ${panel} p-5 space-y-4 self-start`}>
					<div>
						<label
							htmlFor='cid'
							className='block text-sm font-medium text-ink mb-1'>
							Container number
						</label>
						<input
							id='cid'
							value={containerId}
							onChange={(e) => setContainerId(e.target.value)}
							required={!SIDE_ANALYSIS[side].ocr && !containerId}
							className={field}
							placeholder='e.g. TLLU 308628 3'
						/>

						<p className={`mt-1.5 text-sm ${!SIDE_ANALYSIS[side].ocr && !containerId ? "text-signal-700" : "text-ink-3"}`}>
							{SIDE_ANALYSIS[side].ocr
								? "Analyse the rear photo to fill this in, then correct it here if needed."
								: containerId
									? "From the rear end scan. Correct it here if needed."
									: "Analyse the rear end first, or type the number here."}
						</p>

						<div className='mt-2 flex items-center justify-between gap-3 min-h-7'>
							{isoCheck.isValidFormat ? (
								<ContainerMark id={containerId} size='sm' />
							) : (
								<span />
							)}

							<span
								className={`text-sm ${
									isoCheck.isCheckDigitValid
										? "text-ok"
										: isoCheck.isValidFormat
											? "text-signal-700 font-medium"
											: "text-ink-3"
								}`}>
								{isoCheck.isCheckDigitValid
									? "Check digit matches"
									: isoCheck.isValidFormat
										? `Last digit should be ${isoCheck.expectedCheckDigit}`
										: "4 letters, then 7 digits"}
							</span>
						</div>
					</div>

					<div className='grid grid-cols-2 gap-3'>
						<div>
							<label
								htmlFor='iso'
								className='block text-sm font-medium text-ink mb-1'>
								ISO code
							</label>
							<input
								id='iso'
								value={isoCode}
								onChange={(e) => setIsoCode(e.target.value)}
								className={field}
							/>
							<div className='mt-1 text-sm text-ink-3'>
								{isoMeta.capacity} {isoMeta.containerType.toLowerCase()}
							</div>
						</div>

						<div>
							<label
								htmlFor='stage'
								className='block text-sm font-medium text-ink mb-1'>
								Stage
							</label>
							<select
								id='stage'
								value={stage}
								onChange={(e) => setStage(e.target.value as InspectionStage)}
								className={field}>
								<option value='At Entry'>At entry</option>
								<option value='At Exit'>At exit</option>
								<option value='In Yard'>In yard</option>
							</select>
							{pairNote && <p role='status' className='mt-1 text-xs text-ink-2'>{pairNote}</p>}
						</div>
					</div>

					<div className='grid grid-cols-2 gap-3'>
						<div>
							<label
								htmlFor='src'
								className='block text-sm font-medium text-ink mb-1'>
								Taken with
							</label>
							<select
								id='src'
								value={source}
								onChange={(e) => setSource(e.target.value as CaptureSource)}
								className={field}>
								<option value='Mobile Camera'>Phone camera</option>
								<option value='Batch Upload'>CCTV archive</option>
								<option value='Gate CCTV'>Gate CCTV</option>
								<option value='Gantry Portal'>Gantry portal</option>
							</select>
						</div>

						<div>
							<label
								htmlFor='plate'
								className='block text-sm font-medium text-ink mb-1'>
								Trailer plate
							</label>
							<input
								id='plate'
								value={trailerPlate}
								onChange={(e) => setTrailerPlate(e.target.value)}
								className={field}
							/>
						</div>
					</div>

					<p className='text-sm text-ink-3'>
						Recorded under the signed-in account:{" "}
						<b className='text-ink'>{accountName}</b>
					</p>

					{/* Tombol multi-step */}
					{analyzed ? (
						<div className='space-y-2'>
							<button
								type='submit'
								className={`${btn.primary} w-full h-11 text-[15px]`}>
								<CheckCircle2 className='w-4 h-4' />
								Save {SIDE_LABEL[side].toLowerCase()}
							</button>
							<button
								type='button'
								onClick={() => {
									resetPhotoAndAnalysis();
									void openShot(side);
								}}
								className={`${btn.secondary} w-full`}>
								Re-analyse photo
							</button>
						</div>
					) : video && !photo ? null : (
						<button
							type='submit'
							disabled={scanning}
							className={`${btn.primary} w-full h-11 text-[15px]`}>
							{scanning ? (
								<>
									<Loader2 className='w-4 h-4 animate-spin' />
									Analysing photo…
								</>
							) : (
								<>
									<ScanLine className='w-4 h-4' />
									Analyse photo
								</>
							)}
						</button>
					)}

					{/* Tombol Finish — hanya muncul setelah semua 4 sisi selesai */}
					{allSidesCompleted && (
						<button
							type='button'
							onClick={handleFinishInspection}
							disabled={saving}
							className={`${btn.primary} w-full h-11 text-[15px]`}>
							{saving ? (
								<Loader2 className='w-4 h-4 animate-spin' />
							) : (
								<CheckCircle2 className='w-4 h-4' />
							)}
							{saving ? "Saving…" : "Finish inspection"}
						</button>
					)}

					{saveError && <Notice tone='error'>{saveError}</Notice>}

					<p className='text-sm text-ink-3'>
						{allSidesCompleted
							? "All four sides are done. Finish the inspection to save it."
							: video && !photo
								? "Pause the video on a clear picture and analyse it. Then check the result here."
								: "The AI reads the number and marks visible damage. Check its result before saving each side."}
					</p>
				</div>
			</form>
		</div>
	);
}
