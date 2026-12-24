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
	IntegrationEndpoint,
	MeasureRules,
	RateCard,
	ReviewStatus,
	ViewMode,
} from "@/types/cdd";
import {
	INITIAL_ALERTS,
	INITIAL_INTEGRATIONS,
	INITIAL_STREAMS,
} from "@/lib/mock-data";
import { calculateDefectCost, DEFAULT_RATE_CARD } from "@/lib/iso6346";
import { estimateAreaCm2 } from "@/lib/damage-review";
import { useSession } from "@/lib/auth";
import { EMPTY_INSPECTION, fetchInspections, saveInspection } from "@/lib/inspections";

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
	addInspection: (inspection: InspectionRecord, alert?: AlertEvent) => Promise<void>;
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
	const [inspections, setInspections] = useState<InspectionRecord[]>([]);

	useEffect(() => {
		if (!username) return;
		let cancelled = false;
		fetchInspections()
			.then((data) => {
				if (!cancelled) setInspections(data);
			})
			.catch((err) => console.error("Gagal memuat riwayat:", err));
		return () => {
			cancelled = true;
			setInspections([]);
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
			EMPTY_INSPECTION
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

	/** Simpan scan baru ke PostgreSQL, lalu tampilkan. */
	const addInspection = async (inspection: InspectionRecord, alert?: AlertEvent) => {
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
		setInspections((prev) => [{ ...normalized, id: inspectionId }, ...prev]);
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
