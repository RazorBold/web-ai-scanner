"use client";

import React, {
	createContext,
	useContext,
	useEffect,
	useMemo,
	useRef,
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
import { SIDES, allDefects, estimateAreaCm2, reviewOf } from "@/lib/damage-review";
import { useSession } from "@/lib/auth";
import {
	EMPTY_INSPECTION,
	SaveError,
	fetchInspections,
	removeDefect,
	saveDefect,
	saveInspection,
	saveMarker,
	saveNumber,
	saveStatus,
} from "@/lib/inspections";
import { withComparison } from "@/lib/pairing";

/* ================================================================== */
/* 1. Interface                                                        */
/* ================================================================== */

/** Keadaan pemuatan riwayat dari database. */
export type LoadState = "loading" | "ready" | "error";

interface ScannerContextValue {
	inspections: InspectionRecord[];
	loadState: LoadState;
	/** Harga di Repair rates diubah; harga belum disimpan ke database. */
	ratesEdited: boolean;
	/** Masih ada perubahan yang sedang dikirim ke database. */
	saving: boolean;
	/** Perubahan terakhir yang gagal disimpan; layar sudah kembali ke isi database. */
	saveError: string;
	clearSaveError: () => void;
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
	) => Promise<boolean>;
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

/** Umur kerusakan yang sedang ditampilkan, kalau memang sudah dibandingkan. */
function suggestedAge(d: DefectItem): Pick<DefectItem, "age"> {
	return d.ageUnknown ? {} : { age: d.isNewDamage ? "NEW" : "EXISTING" };
}

/* ================================================================== */
/* 3. Provider                                                         */
/* ================================================================== */

export function ScannerProvider({ children }: { children: React.ReactNode }) {
	// --- Inspections: dimuat dari PostgreSQL setelah login ---
	const session = useSession();
	const username = session?.username;
	const [scans, setInspections] = useState<InspectionRecord[]>([]);
	// Dihitung ulang tiap ada perubahan, supaya koreksi nomor juga mengubah pasangannya
	const inspections = useMemo(() => withComparison(scans), [scans]);
	const [loadState, setLoadState] = useState<LoadState>("loading");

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

	const [pending, setPending] = useState(0);
	const [saveError, setSaveError] = useState("");
	// Perubahan dikirim satu per satu sesuai urutan, supaya yang terakhir selalu menang
	const queue = useRef<Promise<unknown>>(Promise.resolve());
	// Ubahan kerusakan ditahan sebentar, supaya mengetik "120" tidak menyimpan 1, 12, lalu 120
	const waiting = useRef(
		new Map<string, { inspectionId: string; patch: Partial<DefectItem> }>(),
	);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

	/** Kirim ke database. Kalau gagal, layar dikembalikan ke isi database. */
	const save = (send: () => Promise<unknown>): Promise<boolean> => {
		setPending((n) => n + 1);
		const result = queue.current.then(async () => {
			try {
				await send();
				return true;
			} catch (err) {
				console.error("Perubahan gagal disimpan:", err);
				setSaveError(
					err instanceof SaveError ? err.message : "Something went wrong while saving.",
				);
				await fetchInspections().then(setInspections, () => undefined);
				return false;
			} finally {
				setPending((n) => n - 1);
			}
		});
		queue.current = result;
		return result;
	};

	const flushDefects = () => {
		clearTimeout(timer.current);
		for (const [defectId, { inspectionId, patch }] of waiting.current) {
			void save(() => saveDefect(inspectionId, defectId, patch));
		}
		if (waiting.current.size > 0) setPending((n) => n - 1);
		waiting.current.clear();
	};

	const saving = pending > 0;
	useEffect(() => {
		if (!saving) return;
		const warn = (e: BeforeUnloadEvent) => e.preventDefault();
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [saving]);

	/** Scan yang masih boleh diubah; setelah Approved, database menolak semua perubahan. */
	const openScan = (id: string) => {
		setSaveError("");
		const scan = inspections.find((item) => item.id === id);
		return scan && scan.status !== "Approved" ? scan : undefined;
	};

	const showChange = (
		id: string,
		change: (item: InspectionRecord) => InspectionRecord,
	) =>
		setInspections((prev) =>
			prev.map((item) => (item.id === id ? change(item) : item)),
		);

	const showDefects = (
		id: string,
		side: ContainerSide,
		change: (defects: DefectItem[]) => DefectItem[],
	) =>
		showChange(id, (item) => {
			const capture = item.captures[side];
			return {
				...item,
				captures: {
					...item.captures,
					[side]: { ...capture, defects: change(capture.defects) },
				},
			};
		});

	const updateInspectionStatus = (id: string, status: ReviewStatus) => {
		const scan = openScan(id);
		if (!scan || scan.status === status) return;
		// Saran yang belum diputuskan ikut disimpan, supaya isi bukti tidak berubah lagi nanti
		const undecided =
			status === "Approved"
				? allDefects(scan)
						.filter((d) => !d.review)
						.map((d) => ({
							...d,
							...suggestedAge(d),
							review: decisionOf(d),
						}))
				: [];
		if (
			status === "Approved" &&
			!window.confirm(
				`Approve ${scan.containerId}? The scan is locked afterwards and cannot be changed.` +
					(undecided.length > 0
						? ` The suggested decision is used for ${undecided.length} findings nobody has decided on.`
						: ""),
			)
		)
			return;
		flushDefects();
		const decided = new Map(undecided.map((d) => [d.id, d]));
		showChange(id, (item) => ({
			...item,
			status,
			reviewedBy: session?.name ?? "",
			reviewedAt: new Date().toLocaleString("id-ID", {
				dateStyle: "medium",
				timeStyle: "short",
			}),
			captures: Object.fromEntries(
				SIDES.map((side) => [
					side,
					{
						...item.captures[side],
						defects: item.captures[side].defects.map(
							(d) => decided.get(d.id) ?? d,
						),
					},
				]),
			) as InspectionRecord["captures"],
		}));
		void save(() => saveStatus(id, status, undecided));
	};

	const decisionOf = (d: DefectItem) => {
		const { tolerated, billable } = reviewOf(d, rateCard.measure);
		return { tolerated, billable };
	};

	const updateInspectionOcr = (
		id: string,
		containerId: string,
		isoCode: string,
		trailerPlate: string,
	) => {
		const scan = openScan(id);
		if (!scan) return;
		const number = containerId.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
		const iso = isoCode.trim().toUpperCase();
		const plate = trailerPlate.trim().toUpperCase();
		// Hanya yang berubah yang dikirim, jadi plat bisa dibetulkan walau nomornya belum
		const change = {
			...(number !== scan.containerId && { container_number: number }),
			...(iso !== scan.isoCode && { iso_code: iso || null }),
			...(plate !== scan.trailerPlate && { trailer_plate: plate || null }),
		};
		if (Object.keys(change).length === 0) return;
		showChange(id, (item) => ({
			...item,
			containerId: number,
			isoCode: iso,
			...mapIsoCodeMeta(iso),
			trailerPlate: plate,
		}));
		void save(() => saveNumber(id, change));
	};

	const deleteDefect = (
		inspectionId: string,
		side: ContainerSide,
		defectId: string,
	) => {
		if (!openScan(inspectionId)) return;
		flushDefects();
		showDefects(inspectionId, side, (defects) =>
			defects.filter((d) => d.id !== defectId),
		);
		void save(() => removeDefect(inspectionId, defectId));
	};

	/** Marker baru muncul setelah tersimpan, karena nomor dan ID-nya dari database. */
	const addDefect = async (
		inspectionId: string,
		side: ContainerSide,
		defect: DefectItem,
	) => {
		const capture = openScan(inspectionId)?.captures[side];
		if (!capture) return false;
		return save(async () => {
			const saved = await saveMarker(inspectionId, defect, capture);
			showDefects(inspectionId, side, (defects) => [
				...defects,
				{ ...defect, ...saved, manual: true },
			]);
		});
	};

	const updateDefect = (
		inspectionId: string,
		side: ContainerSide,
		defectId: string,
		change: Partial<DefectItem>,
	) => {
		const defect = openScan(inspectionId)?.captures[side].defects.find(
			(d) => d.id === defectId,
		);
		if (!defect) return;
		const patch = change.review
			? // Keputusan disimpan bersama umur kerusakan yang jadi dasarnya
				{ ...suggestedAge(defect), ...change }
			: // Data kerusakannya berubah, jadi keputusan lama tidak berlaku lagi
				{ ...change, review: undefined };
		showDefects(inspectionId, side, (defects) =>
			defects.map((d) => (d.id === defectId ? { ...d, ...patch } : d)),
		);
		if (waiting.current.size === 0) setPending((n) => n + 1);
		waiting.current.set(defectId, {
			inspectionId,
			patch: { ...waiting.current.get(defectId)?.patch, ...patch },
		});
		clearTimeout(timer.current);
		timer.current = setTimeout(flushDefects, 500);
	};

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
			saved ?? [{ ...normalized, id: inspectionId }, ...prev],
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
				ratesEdited,
				saving,
				saveError,
				clearSaveError: () => setSaveError(""),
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
