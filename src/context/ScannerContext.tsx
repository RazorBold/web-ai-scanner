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
	ContainerSide,
	DefectItem,
	DefectType,
	InspectionRecord,
	MeasureRules,
	RateCard,
	ReviewStatus,
	ViewMode,
} from "@/types/cdd";
import { calculateDefectCost, DEFAULT_RATE_CARD, mapIsoCodeMeta } from "@/lib/iso6346";
import { estimateAreaCm2 } from "@/lib/damage-review";
import { useSession } from "@/lib/auth";
import { EMPTY_INSPECTION, fetchInspections, saveInspection } from "@/lib/inspections";
import { withComparison } from "@/lib/pairing";

/* ================================================================== */
/* 1. Interface                                                        */
/* ================================================================== */

/** Keadaan pemuatan riwayat dari database. */
export type LoadState = "loading" | "ready" | "error";

interface ScannerContextValue {
	inspections: InspectionRecord[];
	loadState: LoadState;
	/** Ada perubahan yang belum tersimpan ke database (hilang saat refresh). */
	hasUnsavedChanges: boolean;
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
	rateCard: RateCard;
	updateRatePerCm2: (type: DefectType, rateIdr: number) => void;
	updateMeasureRules: (rules: MeasureRules) => void;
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
	addInspection: (inspection: InspectionRecord) => Promise<void>;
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
/* 2. Helper                                                           */
/* ================================================================== */

/** Luas kerusakan. Kalau kosong, dihitung dari kotak dan ukuran foto. */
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

/* ================================================================== */
/* 3. Provider                                                         */
/* ================================================================== */

export function ScannerProvider({ children }: { children: React.ReactNode }) {
	// --- Inspections: dimuat dari PostgreSQL setelah login ---
	const username = useSession()?.username;
	const [scans, setInspections] = useState<InspectionRecord[]>([]);
	// Dihitung ulang tiap ada perubahan, supaya koreksi nomor juga mengubah pasangannya
	const inspections = useMemo(() => withComparison(scans), [scans]);
	const [loadState, setLoadState] = useState<LoadState>("loading");

	// Backend belum punya alamat untuk menyimpan perubahan ini, jadi dicatat
	// supaya layar bisa memberi tahu bahwa perubahannya hanya sementara.
	const [editedIds, setEditedIds] = useState<ReadonlySet<string>>(new Set());
	const [ratesEdited, setRatesEdited] = useState(false);

	useEffect(() => {
		if (!username) return;
		let cancelled = false;
		fetchInspections()
			.then((data) => {
				if (cancelled) return;
				setInspections(data);
				setLoadState("ready");
			})
			.catch((err) => {
				console.error("Gagal memuat riwayat:", err);
				if (!cancelled) setLoadState("error");
			});
		return () => {
			cancelled = true;
			setInspections([]);
			setEditedIds(new Set());
			setLoadState("loading");
		};
	}, [username]);

	// --- Active inspection ID: localStorage (kecil, cepat) ---
	const [activeInspectionId, setActiveInspectionId] = useState<string>(() => {
		if (typeof window !== "undefined") {
			const saved = localStorage.getItem("activeInspectionId");
			if (saved) return saved;
		}
		return "";
	});

	useEffect(() => {
		localStorage.setItem("activeInspectionId", activeInspectionId);
	}, [activeInspectionId]);

	// --- Alerts: dihitung dari scan di database; yang disimpan hanya tanda sudah dibaca ---
	const [readAlertIds, setReadAlertIds] = useState<string[]>(() => {
		if (typeof window === "undefined") return [];
		try {
			const saved = JSON.parse(localStorage.getItem("readAlertIds") ?? "[]");
			return Array.isArray(saved) ? saved : [];
		} catch {
			return [];
		}
	});

	useEffect(() => {
		localStorage.setItem("readAlertIds", JSON.stringify(readAlertIds));
		// Sisa alert contoh dari versi lama
		localStorage.removeItem("alerts");
	}, [readAlertIds]);

	const alerts = useMemo<AlertEvent[]>(() => {
		const read = new Set(readAlertIds);
		return inspections.flatMap((item) => {
			const count = Object.values(item.captures).reduce(
				(sum, cap) => sum + cap.defects.length,
				0,
			);
			if (item.status !== "To Be Reviewed" || count === 0) return [];
			return [
				{
					id: item.id,
					inspectionId: item.id,
					containerId: item.containerId,
					title: "Damage waiting for review",
					description: `${count} ${count === 1 ? "finding" : "findings"} on this scan (${item.stage.toLowerCase()}).`,
					riskLevel: item.riskLevel,
					timestamp: item.surveyDate,
					gateName: item.gateName,
					read: read.has(item.id),
				},
			];
		});
	}, [inspections, readAlertIds]);

	// --- State lain ---
	const [activeSide, setActiveSide] = useState<ContainerSide>("REAR");
	const [activeViewMode, setActiveViewMode] = useState<ViewMode>("markers");
	const [rateCard, setRateCard] = useState<RateCard>(DEFAULT_RATE_CARD);

	const activeInspection = useMemo(() => {
		return (
			inspections.find((item) => item.id === activeInspectionId) ??
			inspections[0] ??
			EMPTY_INSPECTION
		);
	}, [inspections, activeInspectionId]);

	const unreadAlertsCount = useMemo(
		() => alerts.filter((a) => !a.read).length,
		[alerts],
	);

	/* ---------------- Alerts ---------------- */

	const markAlertRead = (id: string) => {
		setReadAlertIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
	};

	const markAllAlertsRead = () => {
		setReadAlertIds((prev) => [
			...new Set([...prev, ...alerts.map((a) => a.id)]),
		]);
	};

	/* ---------------- Rate card ---------------- */

	const updateRatePerCm2 = (type: DefectType, rateIdr: number) => {
		setRatesEdited(true);
		setRateCard((prev) => ({
			...prev,
			ratesPerCm2Idr: { ...prev.ratesPerCm2Idr, [type]: Math.max(0, rateIdr) },
		}));
	};

	const updateMeasureRules = (measure: MeasureRules) => {
		setRatesEdited(true);
		setRateCard((prev) => ({ ...prev, measure }));
	};

	/* ---------------- Inspection mutations ---------------- */

	/** Ubah satu inspeksi di layar dan tandai belum tersimpan ke database. */
	const editInspection = (
		id: string,
		change: (item: InspectionRecord) => InspectionRecord,
	) => {
		setInspections((prev) =>
			prev.map((item) => (item.id === id ? change(item) : item)),
		);
		setEditedIds((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
	};

	const editDefects = (
		id: string,
		side: ContainerSide,
		change: (defects: DefectItem[]) => DefectItem[],
	) =>
		editInspection(id, (item) => {
			const capture = item.captures[side];
			return {
				...item,
				captures: {
					...item.captures,
					[side]: { ...capture, defects: change(capture.defects) },
				},
			};
		});

	const updateInspectionStatus = (id: string, status: ReviewStatus) =>
		editInspection(id, (item) => ({ ...item, status }));

	const updateInspectionOcr = (
		id: string,
		containerId: string,
		isoCode: string,
		trailerPlate: string,
	) =>
		editInspection(id, (item) => ({
			...item,
			containerId: containerId.toUpperCase(),
			isoCode: isoCode.toUpperCase(),
			...mapIsoCodeMeta(isoCode),
			trailerPlate: trailerPlate.toUpperCase(),
		}));

	const deleteDefect = (
		inspectionId: string,
		side: ContainerSide,
		defectId: string,
	) =>
		editDefects(inspectionId, side, (defects) =>
			defects.filter((d) => d.id !== defectId),
		);

	const addDefect = (
		inspectionId: string,
		side: ContainerSide,
		defect: DefectItem,
	) => editDefects(inspectionId, side, (defects) => [...defects, defect]);

	const updateDefect = (
		inspectionId: string,
		side: ContainerSide,
		defectId: string,
		patch: Partial<DefectItem>,
	) =>
		editDefects(inspectionId, side, (defects) =>
			defects.map((d) => (d.id === defectId ? { ...d, ...patch } : d)),
		);

	/** Simpan scan baru ke PostgreSQL, lalu tampilkan. */
	const addInspection = async (inspection: InspectionRecord) => {
		// Lengkapi luas kerusakan sebelum disimpan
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

		const inspectionId = await saveInspection(normalized);
		// Tampilkan persis seperti yang tersimpan di database. Kalau gagal dimuat
		// ulang, scannya tetap sudah tersimpan, jadi jangan dianggap gagal.
		let saved: InspectionRecord[] | null = null;
		try {
			saved = await fetchInspections();
		} catch (err) {
			console.error("Scan tersimpan, tetapi riwayat gagal dimuat ulang:", err);
		}
		setInspections((prev) =>
			saved
				? saved.map((item) =>
						editedIds.has(item.id)
							? (prev.find((p) => p.id === item.id) ?? item)
							: item,
					)
				: [{ ...normalized, id: inspectionId }, ...prev],
		);
		if (saved) setLoadState("ready");
		setActiveInspectionId(inspectionId);
	};

	/* ---------------- Totals ---------------- */

	const getSideTotals = (inspection: InspectionRecord, side: ContainerSide) => {
		const capture = inspection.captures[side];
		const defects = capture?.defects ?? [];
		let areaCm2 = 0;
		let cost = 0;
		for (const d of defects) {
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
				loadState,
				hasUnsavedChanges: editedIds.size > 0 || ratesEdited,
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
				rateCard,
				updateRatePerCm2,
				updateMeasureRules,
				updateInspectionStatus,
				updateInspectionOcr,
				deleteDefect,
				addDefect,
				updateDefect,
				addInspection,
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
