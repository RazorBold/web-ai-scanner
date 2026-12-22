"use client";

import React, {
	createContext,
	useContext,
	useEffect,
	useMemo,
	useState,
} from "react";
import {
	AlertEvent,
	CameraCapture,
	CameraStream,
	ContainerSide,
	CurrencyCode,
	DefectItem,
	DefectType,
	DeploymentMode,
	InspectionRecord,
	InspectionStage,
	CaptureSource,
	RiskLevel,
	IntegrationEndpoint,
	MeasureRules,
	RateCard,
	ReviewStatus,
	ViewMode,
} from "@/types/cdd";
import {
	INITIAL_ALERTS,
	INITIAL_INSPECTIONS,
	INITIAL_INTEGRATIONS,
	INITIAL_STREAMS,
} from "@/lib/mock-data";
import { calculateDefectCost, DEFAULT_RATE_CARD } from "@/lib/iso6346";
import { estimateAreaCm2 } from "@/lib/damage-review"; // ✅ FIX: dipakai untuk fallback area
import { supabase } from "@/lib/supabase";

/* ================================================================== */
/* 1. Interface                                                        */
/* ================================================================== */

interface ScannerContextValue {
	inspections: InspectionRecord[];
	activeInspection: InspectionRecord;
	activeInspectionId: string;
	setActiveInspectionId: (id: string) => void;
	activeSide: ContainerSide;
	setActiveSide: (side: ContainerSide) => void;
	activeViewMode: ViewMode;
	setActiveViewMode: (mode: ViewMode) => void;
	alerts: AlertEvent[];
	unreadAlertsCount: number;
	markAlertRead: (id: string) => void;
	markAllAlertsRead: () => void;
	streams: CameraStream[];
	updateStreamFilter: (
		streamId: string,
		envFilter: CameraStream["envFilter"],
	) => void;
	toggleStreamCalibration: (streamId: string) => void;
	rateCard: RateCard;
	setCurrency: (currency: CurrencyCode) => void;
	updateRatePerCm2: (type: DefectType, rateIdr: number) => void;
	updateMeasureRules: (rules: MeasureRules) => void;
	deploymentMode: DeploymentMode;
	setDeploymentMode: (mode: DeploymentMode) => void;
	integrations: IntegrationEndpoint[];
	toggleIntegration: (id: string) => void;
	triggerIntegrationTest: (id: string) => void;
	updateInspectionStatus: (id: string, status: ReviewStatus) => void;
	updateInspectionOcr: (
		id: string,
		containerId: string,
		isoCode: string,
		trailerPlate: string,
	) => void;
	deleteDefect: (
		inspectionId: string,
		side: ContainerSide,
		defectId: string,
	) => void;
	addDefect: (
		inspectionId: string,
		side: ContainerSide,
		defect: DefectItem,
	) => void;
	updateDefect: (
		inspectionId: string,
		side: ContainerSide,
		defectId: string,
		patch: Partial<DefectItem>,
	) => void;
	addInspection: (inspection: InspectionRecord, alert?: AlertEvent) => void;
	retrySyncInspection: (id: string) => void;
	getInspectionTotals: (inspection: InspectionRecord) => {
		totalAreaCm2: number;
		totalCost: number;
		totalDefects: number;
		newDefectsCount: number;
	};
	getSideTotals: (
		inspection: InspectionRecord,
		side: ContainerSide,
	) => {
		areaCm2: number;
		cost: number;
		count: number;
	};
}

const ScannerContext = createContext<ScannerContextValue | null>(null);

/* ================================================================== */
/* 2. Type definitions untuk Supabase rows                             */
/* ================================================================== */

type DefectRow = {
	id: string;
	capture_id: string | null;
	inspection_id: string;
	side: string;
	marker_number: number | null;
	type: string;
	label: string | null;
	severity: string | null;
	panel_section: number | null;
	area_cm2: number | null;
	length_cm: number | null; // ✅ FIX: kolom baru
	depth_mm: number | null; // ✅ FIX: kolom baru
	to_metal: boolean | null; // ✅ FIX: kolom baru
	confidence: number | null;
	is_new_damage: boolean | null;
	bbox_x: number | null;
	bbox_y: number | null;
	bbox_w: number | null;
	bbox_h: number | null;
	hotspot_cx: number | null;
	hotspot_cy: number | null;
	hotspot_r: number | null;
	hotspot_intensity: number | null;
	created_at: string;
};

type CaptureRow = {
	id: string;
	inspection_id: string;
	side: string;
	camera_id: string | null;
	timestamp: string | null;
	image_url: string | null;
	width: number | null;
	height: number | null;
	created_at: string;
	ocr_bbox: { x: number; y: number; w: number; h: number } | null;
	iso_bbox: { x: number; y: number; w: number; h: number } | null;
	defects?: DefectRow[];
};

type InspectionRow = {
	id: string;
	report_number: string;
	container_id: string;
	iso_code: string | null;
	capacity: string | null;
	container_type: string | null;
	trailer_plate: string | null;
	stage: string;
	source: string;
	gate_name: string | null;
	hazmat_status: string | null;
	seal_status: string | null;
	risk_level: string;
	status: string;
	captured_by: string | null;
	contact: string | null;
	manager: string | null;
	carrier_type: string | null;
	entry_date: string | null;
	survey_date: string | null;
	ocr_confidence: number | null;
	sync_status: string | null;
	pms_synced: boolean | null;
	wms_synced: boolean | null;
	created_at: string;
	updated_at: string;
	captures?: CaptureRow[];
};

/* ================================================================== */
/* 3. Helper: map DB row ↔ domain model                                */
/* ================================================================== */

/**
 * ✅ FIX — Sumber kebenaran tunggal untuk area defect.
 * Kalau areaCm2 kosong/0 tapi bbox ada, hitung ulang dari bbox + dimensi
 * capture. Ini menyelamatkan data lama yang tersimpan dengan area_cm2 NULL.
 */
function resolveAreaCm2(
	d: {
		areaCm2?: number | null;
		bbox?: { x: number; y: number; w: number; h: number } | null;
	},
	capture?: { width?: number; height?: number } | null,
): number {
	if (d.areaCm2 && d.areaCm2 > 0) return d.areaCm2;
	if (d.bbox && d.bbox.w > 0 && d.bbox.h > 0) {
		const cap = (capture ?? {}) as CameraCapture;
		if (!cap.width || !cap.height) return 0;
		return estimateAreaCm2(d.bbox, cap);
	}
	return 0;
}

/** Konversi row Supabase (snake_case) ke InspectionRecord (camelCase). */
function rowToInspection(row: InspectionRow): InspectionRecord {
	const capturesArray = row.captures ?? [];
	const captures = capturesArray.reduce(
		(acc: Record<string, unknown>, cap: CaptureRow) => {
			acc[cap.side] = {
				side: cap.side,
				cameraId: cap.camera_id ?? "",
				timestamp: cap.timestamp ?? "",
				imageUrl: cap.image_url ?? "",
				width: cap.width ?? 0,
				height: cap.height ?? 0,
				ocrBbox: cap.ocr_bbox ?? undefined,
				isoBbox: cap.iso_bbox ?? undefined,
				defects: (cap.defects ?? []).map((d: DefectRow) => {
					const bbox = {
						x: d.bbox_x ?? 0,
						y: d.bbox_y ?? 0,
						w: d.bbox_w ?? 0,
						h: d.bbox_h ?? 0,
					};
					return {
						id: d.id,
						markerNumber: d.marker_number ?? 0,
						type: d.type as DefectType,
						label: d.label ?? "",
						severity: (d.severity ?? "MINOR") as DefectItem["severity"],
						side: cap.side as ContainerSide,
						panelSection: d.panel_section ?? 0,
						// ✅ FIX: fallback hitung dari bbox kalau area_cm2 NULL/0
						areaCm2: resolveAreaCm2(
							{ areaCm2: d.area_cm2, bbox },
							{ width: cap.width ?? 0, height: cap.height ?? 0 },
						),
						// ✅ FIX: jangan buang pengukuran manual
						lengthCm: d.length_cm ?? undefined,
						depthMm: d.depth_mm ?? undefined,
						toMetal: d.to_metal ?? undefined,
						confidence: d.confidence ?? 0,
						isNewDamage: d.is_new_damage ?? true,
						bbox,
						hotspot: {
							cx: d.hotspot_cx ?? 0,
							cy: d.hotspot_cy ?? 0,
							r: d.hotspot_r ?? 0,
							intensity: d.hotspot_intensity ?? 0,
						},
					} satisfies DefectItem;
				}),
			};
			return acc;
		},
		{} as Record<string, unknown>,
	);

	for (const s of ["LEFT", "RIGHT", "TOP", "REAR"]) {
		if (!captures[s]) {
			captures[s] = {
				side: s,
				cameraId: "",
				timestamp: "",
				imageUrl: "",
				width: 0,
				height: 0,
				defects: [],
			};
		}
	}

	return {
		id: row.id,
		reportNumber: row.report_number,
		containerId: row.container_id,
		isoCode: row.iso_code ?? "",
		capacity: row.capacity ?? "",
		containerType: row.container_type ?? "",
		trailerPlate: row.trailer_plate ?? "",
		stage: row.stage as InspectionStage,
		source: row.source as CaptureSource,
		gateName: row.gate_name ?? "",
		hazmatStatus: (row.hazmat_status ??
			"N/A") as InspectionRecord["hazmatStatus"],
		sealStatus: (row.seal_status ?? "Intact") as InspectionRecord["sealStatus"],
		riskLevel: row.risk_level as RiskLevel,
		status: row.status as ReviewStatus,
		capturedBy: row.captured_by ?? "",
		contact: row.contact ?? "",
		manager: row.manager ?? "",
		carrierType: row.carrier_type ?? "",
		entryDate: row.entry_date ?? "",
		surveyDate: row.survey_date ?? "",
		ocrConfidence: row.ocr_confidence ?? 0,
		syncStatus: (row.sync_status ??
			"Pending") as InspectionRecord["syncStatus"],
		pmsSynced: row.pms_synced ?? false,
		wmsSynced: row.wms_synced ?? true,
		captures: captures as InspectionRecord["captures"],
	};
}

/** Konversi InspectionRecord ke row Supabase (snake_case). */
function inspectionToRow(insp: InspectionRecord) {
	return {
		id: insp.id,
		report_number: insp.reportNumber,
		container_id: insp.containerId,
		iso_code: insp.isoCode,
		capacity: insp.capacity,
		container_type: insp.containerType,
		trailer_plate: insp.trailerPlate,
		stage: insp.stage,
		source: insp.source,
		gate_name: insp.gateName,
		hazmat_status: insp.hazmatStatus,
		seal_status: insp.sealStatus,
		risk_level: insp.riskLevel,
		status: insp.status,
		captured_by: insp.capturedBy,
		contact: insp.contact,
		manager: insp.manager,
		carrier_type: insp.carrierType,
		entry_date: insp.entryDate,
		survey_date: insp.surveyDate,
		ocr_confidence: insp.ocrConfidence,
		sync_status: insp.syncStatus,
		pms_synced: insp.pmsSynced,
		wms_synced: insp.wmsSynced,
	};
}

/**
 * Simpan satu inspection + captures + defects ke Supabase.
 * Menggunakan upsert agar idempotent (aman dipanggil berulang).
 */
async function persistInspectionToSupabase(insp: InspectionRecord) {
	try {
		// 1. Upsert inspection
		const { error: inspError } = await supabase
			.from("inspections")
			.upsert(inspectionToRow(insp), { onConflict: "id" });

		if (inspError) {
			console.error("[Supabase] Failed to upsert inspection:", inspError);
			return;
		}

		// 2. Upsert captures (4 sisi)
		for (const [side, capture] of Object.entries(insp.captures)) {
			const captureRow = {
				inspection_id: insp.id,
				side,
				camera_id: capture.cameraId,
				timestamp: capture.timestamp,
				image_url: capture.imageUrl,
				width: capture.width,
				height: capture.height,
			};

			const { error: capError } = await supabase
				.from("captures")
				.upsert(captureRow, { onConflict: "inspection_id,side" });

			if (capError) {
				console.error(`[Supabase] Failed to upsert capture ${side}:`, capError);
				continue;
			}

			// 3. Upsert defects untuk capture ini
			if (capture.defects.length > 0) {
				const defectRows = capture.defects.map((d) => ({
					id: d.id,
					inspection_id: insp.id,
					side,
					marker_number: d.markerNumber,
					type: d.type,
					label: d.label,
					severity: d.severity,
					panel_section: d.panelSection,
					// ✅ FIX: simpan area hasil resolve (bukan 0 mentah)
					area_cm2: resolveAreaCm2(d, capture) || d.areaCm2 || null,
					// ✅ FIX: simpan pengukuran manual
					length_cm: d.lengthCm ?? null,
					depth_mm: d.depthMm ?? null,
					to_metal: d.toMetal ?? null,
					confidence: d.confidence,
					is_new_damage: d.isNewDamage,
					bbox_x: d.bbox.x,
					bbox_y: d.bbox.y,
					bbox_w: d.bbox.w,
					bbox_h: d.bbox.h,
					hotspot_cx: d.hotspot.cx,
					hotspot_cy: d.hotspot.cy,
					hotspot_r: d.hotspot.r,
					hotspot_intensity: d.hotspot.intensity,
				}));

				const { error: defError } = await supabase
					.from("defects")
					.upsert(defectRows, { onConflict: "id" });

				if (defError) {
					console.error(
						`[Supabase] Failed to upsert defects for ${side}:`,
						defError,
					);
				}
			}
		}
	} catch (err) {
		console.error("[Supabase] Unexpected error persisting inspection:", err);
	}
}

/* ================================================================== */
/* 4. Provider                                                         */
/* ================================================================== */

export function ScannerProvider({ children }: { children: React.ReactNode }) {
	// --- Inspections: load dari Supabase saat mount ---
	const [inspections, setInspections] = useState<InspectionRecord[]>([]);

	useEffect(() => {
		let cancelled = false;

		async function load() {
			try {
				const { data, error } = await supabase
					.from("inspections")
					.select(
						`
            *,
            captures!inspection_id (
              *,
              defects!capture_id (*)
            )
          `,
					)
					.order("created_at", { ascending: false });

				if (error) {
					console.error("[Supabase] Failed to load inspections:", error);
					if (!cancelled) setInspections(INITIAL_INSPECTIONS);
					return;
				}

				if (cancelled) return;

				if (data && data.length > 0) {
					const mapped = (data as InspectionRow[]).map(rowToInspection);
					setInspections(mapped);
				} else {
					setInspections(INITIAL_INSPECTIONS);
				}
			} catch (err) {
				console.error("[Supabase] Unexpected error loading inspections:", err);
				if (!cancelled) setInspections(INITIAL_INSPECTIONS);
			}
		}

		load();
		return () => {
			cancelled = true;
		};
	}, []);

	// --- Active inspection ID: localStorage (kecil, cepat) ---
	const [activeInspectionId, setActiveInspectionId] = useState<string>(() => {
		if (typeof window !== "undefined") {
			const saved = localStorage.getItem("activeInspectionId");
			if (saved) return saved;
		}
		return INITIAL_INSPECTIONS[0].id;
	});

	useEffect(() => {
		localStorage.setItem("activeInspectionId", activeInspectionId);
	}, [activeInspectionId]);

	// --- Alerts: localStorage (kecil, sering berubah) ---
	const [alerts, setAlerts] = useState<AlertEvent[]>(() => {
		if (typeof window !== "undefined") {
			const saved = localStorage.getItem("alerts");
			if (saved) {
				try {
					return JSON.parse(saved);
				} catch (e) {
					console.error("Failed to parse alerts from localStorage", e);
				}
			}
		}
		return INITIAL_ALERTS;
	});

	useEffect(() => {
		localStorage.setItem("alerts", JSON.stringify(alerts));
	}, [alerts]);

	// --- State lain ---
	const [activeSide, setActiveSide] = useState<ContainerSide>("REAR");
	const [activeViewMode, setActiveViewMode] = useState<ViewMode>("markers");
	const [streams, setStreams] = useState<CameraStream[]>(INITIAL_STREAMS);
	const [rateCard, setRateCard] = useState<RateCard>(DEFAULT_RATE_CARD);
	const [deploymentMode, setDeploymentMode] =
		useState<DeploymentMode>("Hybrid Edge-Cloud");
	const [integrations, setIntegrations] =
		useState<IntegrationEndpoint[]>(INITIAL_INTEGRATIONS);

	const activeInspection = useMemo(() => {
		return (
			inspections.find((item) => item.id === activeInspectionId) ??
			inspections[0] ??
			INITIAL_INSPECTIONS[0]
		);
	}, [inspections, activeInspectionId]);

	const unreadAlertsCount = useMemo(
		() => alerts.filter((a) => !a.read).length,
		[alerts],
	);

	/* ---------------- Alerts ---------------- */

	const markAlertRead = (id: string) => {
		setAlerts((prev) =>
			prev.map((a) => (a.id === id ? { ...a, read: true } : a)),
		);
	};

	const markAllAlertsRead = () => {
		setAlerts((prev) => prev.map((a) => ({ ...a, read: true })));
	};

	/* ---------------- Streams ---------------- */

	const updateStreamFilter = (
		streamId: string,
		envFilter: CameraStream["envFilter"],
	) => {
		setStreams((prev) =>
			prev.map((s) => (s.id === streamId ? { ...s, envFilter } : s)),
		);
	};

	const toggleStreamCalibration = (streamId: string) => {
		setStreams((prev) =>
			prev.map((s) =>
				s.id === streamId ? { ...s, calibrated: !s.calibrated } : s,
			),
		);
	};

	/* ---------------- Rate card ---------------- */

	const setCurrency = (currency: CurrencyCode) => {
		setRateCard((prev) => ({ ...prev, currency }));
	};

	const updateRatePerCm2 = (type: DefectType, rateIdr: number) => {
		setRateCard((prev) => ({
			...prev,
			ratesPerCm2Idr: { ...prev.ratesPerCm2Idr, [type]: Math.max(0, rateIdr) },
		}));
	};

	const updateMeasureRules = (measure: MeasureRules) => {
		setRateCard((prev) => ({ ...prev, measure }));
	};

	/* ---------------- Integrations ---------------- */

	const toggleIntegration = (id: string) => {
		setIntegrations((prev) =>
			prev.map((intg) =>
				intg.id === id ? { ...intg, enabled: !intg.enabled } : intg,
			),
		);
	};

	const triggerIntegrationTest = (id: string) => {
		const now = new Date().toISOString().replace("T", " ").slice(0, 19);
		setIntegrations((prev) =>
			prev.map((intg) =>
				intg.id === id ? { ...intg, lastDelivery: now, lastStatus: 200 } : intg,
			),
		);
	};

	/* ---------------- Inspection mutations ---------------- */

	const updateInspectionStatus = (id: string, status: ReviewStatus) => {
		setInspections((prev) =>
			prev.map((item) => (item.id === id ? { ...item, status } : item)),
		);
	};

	const updateInspectionOcr = (
		id: string,
		containerId: string,
		isoCode: string,
		trailerPlate: string,
	) => {
		setInspections((prev) =>
			prev.map((item) =>
				item.id === id
					? {
							...item,
							containerId: containerId.toUpperCase(),
							isoCode: isoCode.toUpperCase(),
							trailerPlate: trailerPlate.toUpperCase(),
						}
					: item,
			),
		);
	};

	const deleteDefect = (
		inspectionId: string,
		side: ContainerSide,
		defectId: string,
	) => {
		setInspections((prev) =>
			prev.map((item) => {
				if (item.id !== inspectionId) return item;
				const capture = item.captures[side];
				return {
					...item,
					captures: {
						...item.captures,
						[side]: {
							...capture,
							defects: capture.defects.filter((d) => d.id !== defectId),
						},
					},
				};
			}),
		);
	};

	const addDefect = (
		inspectionId: string,
		side: ContainerSide,
		defect: DefectItem,
	) => {
		setInspections((prev) =>
			prev.map((item) => {
				if (item.id !== inspectionId) return item;
				const capture = item.captures[side];
				return {
					...item,
					captures: {
						...item.captures,
						[side]: {
							...capture,
							defects: [...capture.defects, defect],
						},
					},
				};
			}),
		);
	};

	const updateDefect = (
		inspectionId: string,
		side: ContainerSide,
		defectId: string,
		patch: Partial<DefectItem>,
	) => {
		setInspections((prev) =>
			prev.map((item) => {
				if (item.id !== inspectionId) return item;
				const capture = item.captures[side];
				return {
					...item,
					captures: {
						...item.captures,
						[side]: {
							...capture,
							defects: capture.defects.map((d) =>
								d.id === defectId ? { ...d, ...patch } : d,
							),
						},
					},
				};
			}),
		);
	};

	/**
	 * Tambah inspection baru ATAU merge ke yang existing (jika container ID sama).
	 * Langsung persist ke Supabase.
	 */
	const addInspection = (inspection: InspectionRecord, alert?: AlertEvent) => {
		const normalizedContainerId = inspection.containerId
			.replace(/\s/g, "")
			.toUpperCase();
		const existing = inspections.find(
			(item) =>
				item.containerId.replace(/\s/g, "").toUpperCase() ===
				normalizedContainerId,
		);
		const inspectionId = existing?.id ?? inspection.id;

		setInspections((prev) => {
			let next: InspectionRecord[];

			if (!existing) {
				// ✅ FIX: normalisasi area defect incoming sebelum simpan
				const normalized: InspectionRecord = {
					...inspection,
					captures: Object.fromEntries(
						Object.entries(inspection.captures).map(([side, cap]) => [
							side,
							{
								...cap,
								defects: cap.defects.map((d) => ({
									...d,
									areaCm2: resolveAreaCm2(d, cap) || d.areaCm2,
								})),
							},
						]),
					) as InspectionRecord["captures"],
				};
				next = [normalized, ...prev];
			} else {
				const merged: InspectionRecord = {
					...existing,
					...inspection,
					id: existing.id,
					reportNumber: existing.reportNumber,
					captures: { ...existing.captures },
				};

				for (const side of Object.keys(
					inspection.captures,
				) as ContainerSide[]) {
					const incoming = inspection.captures[side];
					if (!incoming.imageUrl) continue;
					const current = existing.captures[side];
					merged.captures[side] = {
						...incoming,
						defects: incoming.defects.map((defect, index) => ({
							...defect,
							id: `${existing.id}-${side.toLowerCase()}-${Date.now()}-${index}`,
							markerNumber: current.defects.length + index + 1,
							side,
							// ✅ FIX: pastikan area terisi sebelum di-persist
							areaCm2: resolveAreaCm2(defect, incoming) || defect.areaCm2,
						})),
					};
				}

				next = prev.map((item) => (item.id === existing.id ? merged : item));
			}

			// Persist ke Supabase (fire-and-forget)
			const toPersist = next.find((i) => i.id === inspectionId);
			if (toPersist) persistInspectionToSupabase(toPersist);

			return next;
		});

		setActiveInspectionId(inspectionId);

		if (alert) {
			setAlerts((prev) => [{ ...alert, inspectionId }, ...prev]);
		}
	};

	const retrySyncInspection = (id: string) => {
		setInspections((prev) =>
			prev.map((item) =>
				item.id === id
					? { ...item, syncStatus: "Synced", pmsSynced: true, wmsSynced: true }
					: item,
			),
		);
	};

	/* ---------------- Totals ---------------- */

	const getSideTotals = (inspection: InspectionRecord, side: ContainerSide) => {
		const capture = inspection.captures[side];
		const defects = capture?.defects ?? [];
		let areaCm2 = 0;
		let cost = 0;
		for (const d of defects) {
			// ✅ FIX: pakai area yang sudah di-resolve dari bbox
			const area = resolveAreaCm2(d, capture);
			areaCm2 += area;
			cost += calculateDefectCost({ ...d, areaCm2: area }, rateCard);
		}
		return { areaCm2, cost, count: defects.length };
	};

	const getInspectionTotals = (inspection: InspectionRecord) => {
		if (!inspection || !inspection.captures) {
			return {
				totalAreaCm2: 0,
				totalCost: 0,
				totalDefects: 0,
				newDefectsCount: 0,
			};
		}

		const sides: ContainerSide[] = ["LEFT", "TOP", "RIGHT", "REAR"];
		let totalAreaCm2 = 0;
		let totalCost = 0;
		let totalDefects = 0;
		let newDefectsCount = 0;

		for (const side of sides) {
			const capture = inspection.captures[side];
			const defects = capture?.defects ?? [];
			for (const d of defects) {
				// ✅ FIX: pakai area yang sudah di-resolve dari bbox
				const area = resolveAreaCm2(d, capture);
				totalAreaCm2 += area;
				totalCost += calculateDefectCost({ ...d, areaCm2: area }, rateCard);
				totalDefects += 1;
				if (d.isNewDamage) newDefectsCount += 1;
			}
		}

		return { totalAreaCm2, totalCost, totalDefects, newDefectsCount };
	};

	/* ---------------- Render ---------------- */

	return (
		<ScannerContext.Provider
			value={{
				inspections,
				activeInspection,
				activeInspectionId,
				setActiveInspectionId,
				activeSide,
				setActiveSide,
				activeViewMode,
				setActiveViewMode,
				alerts,
				unreadAlertsCount,
				markAlertRead,
				markAllAlertsRead,
				streams,
				updateStreamFilter,
				toggleStreamCalibration,
				rateCard,
				setCurrency,
				updateRatePerCm2,
				updateMeasureRules,
				deploymentMode,
				setDeploymentMode,
				integrations,
				toggleIntegration,
				triggerIntegrationTest,
				updateInspectionStatus,
				updateInspectionOcr,
				deleteDefect,
				addDefect,
				updateDefect,
				addInspection,
				retrySyncInspection,
				getInspectionTotals,
				getSideTotals,
			}}>
			{children}
		</ScannerContext.Provider>
	);
}

export function useScanner() {
	const ctx = useContext(ScannerContext);
	if (!ctx) {
		throw new Error("useScanner must be used within a ScannerProvider");
	}
	return ctx;
}
