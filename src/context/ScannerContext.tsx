"use client";

import React, {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	AlertEvent,
	ContainerSide,
	DefectItem,
	InspectionRecord,
	RateCard,
	ReviewStatus,
	ViewMode,
} from "@/types/cdd";
import { calculateDefectCost, DEFAULT_RATE_CARD, mapIsoCodeMeta } from "@/lib/iso6346";
import { SIDES, allDefects, needsConfirming, reviewOf } from "@/lib/damage-review";
import { estimateAreaCm2 } from "@/lib/measure";
import { useSession } from "@/lib/auth";
import { BACKGROUND, SessionEnded, fetchUpdates } from "@/lib/messages";
import {
	SaveError,
	fetchInspections,
	removeDefect,
	removeInspection,
	saveDefect,
	saveInspection,
	saveMarker,
	saveNumber,
	saveStatus,
} from "@/lib/inspections";
import { fetchRates, type RateVersion, type Rates } from "@/lib/rates";
import { buildAlerts, fetchReadAlerts, saveReadAlerts } from "@/lib/alerts";
import { CameraProblem, CameraStatus, NoCctvAccess, cameraProblems, fetchCameras } from "@/lib/cameras";
import { scanName, withComparison } from "@/lib/pairing";
import { ask } from "@/components/Dialog";

/* ================================================================== */
/* 1. Interface                                                        */
/* ================================================================== */

/** Keadaan pemuatan riwayat dari database. */
export type LoadState = "loading" | "ready" | "error" | "ended";

/** Pemberitahuan singkat yang muncul saat ada sesuatu yang baru. */
export interface Notice {
	id: string;
	title: string;
	detail: string;
	href: string;
	/** Scan yang dibuka saat diklik. */
	scanId?: string;
}

/** Jeda antar pengecekan kamera. */
const CAMERA_MS = 5000;

const ACTIVE_SCAN_KEY = "activeInspectionId";

/** Jeda antar pengecekan data baru. */
const REFRESH_MS = 3000;

interface ScannerContextValue {
	inspections: InspectionRecord[];
	loadState: LoadState;
	notices: Notice[];
	dismissNotice: (id: string) => void;
	unreadMessages: number;
	/** Berganti setiap ada pesan baru atau pesan dibaca. */
	messagesVersion: string;
	/** Masih ada perubahan yang sedang dikirim ke database. */
	saving: boolean;
	/** Perubahan terakhir yang gagal disimpan; layar sudah kembali ke isi database. */
	saveError: string;
	clearSaveError: () => void;
	/** Scan yang baru dimasukkan atau dipilih. Kosong kalau belum ada. */
	activeInspection: InspectionRecord | undefined;
	activeInspectionId: string;
	setActiveInspectionId: (id: string) => void;
	activeSide: ContainerSide;
	setActiveSide: (side: ContainerSide) => void;
	activeViewMode: ViewMode;
	setActiveViewMode: (mode: ViewMode) => void;
	/** Null selama belum diketahui, atau kalau akun ini tidak boleh menonton CCTV. */
	cameras: CameraStatus | null;
	cameraAlerts: CameraProblem[];
	alerts: AlertEvent[];
	unreadAlertsCount: number;
	markAlertRead: (id: string) => void;
	markAllAlertsRead: () => void;
	/** Null selama belum dimuat. */
	rates: Rates | null;
	setRates: (rates: Rates) => void;
	/** Tarif yang berlaku sekarang, untuk scan baru. */
	rateCard: RateCard;
	/** Tarif yang berlaku saat scan itu disimpan. */
	rateVersionOf: (scan: InspectionRecord | undefined) => RateVersion | undefined;
	rateCardOf: (scan: InspectionRecord | undefined) => RateCard;
	/** Approve bertanya dulu, karena scan terkunci setelahnya. */
	updateInspectionStatus: (id: string, status: ReviewStatus) => Promise<void>;
	/** Hanya admin, dan bertanya dulu. Scan yang sudah disetujui juga bisa dihapus. */
	deleteInspection: (id: string) => Promise<void>;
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
	capture: { width?: number; height?: number },
	isoCode: string,
): number {
	if (d.areaCm2 && d.areaCm2 > 0) return d.areaCm2;
	if (d.bbox && d.bbox.w > 0 && d.bbox.h > 0) {
		if (!capture.width || !capture.height) return 0;
		return estimateAreaCm2(d.bbox, capture, isoCode);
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
	const name = session?.name;
	const [scans, setInspections] = useState<InspectionRecord[]>([]);
	// Dihitung ulang tiap ada perubahan, supaya koreksi nomor juga mengubah pasangannya
	const inspections = useMemo(() => withComparison(scans), [scans]);
	const [loadState, setLoadState] = useState<LoadState>("loading");

	const [rates, setRates] = useState<Rates | null>(null);

	// --- Scan yang sedang dibuka: hanya diingat selama tab ini terbuka ---
	const [activeInspectionId, setActiveInspectionId] = useState<string>(() => {
		if (typeof window !== "undefined") {
			const saved = sessionStorage.getItem(ACTIVE_SCAN_KEY);
			if (saved) return saved;
		}
		return "";
	});

	useEffect(() => {
		sessionStorage.setItem(ACTIVE_SCAN_KEY, activeInspectionId);
	}, [activeInspectionId]);

	// --- Pembaruan otomatis ---
	const [notices, setNotices] = useState<Notice[]>([]);
	const [unreadMessages, setUnreadMessages] = useState(0);
	const [messagesVersion, setMessagesVersion] = useState("");
	/** Null selama belum dimuat, supaya alert lama tidak sempat tampil sebagai baru. */
	const [readAlerts, setReadAlerts] = useState<Set<string> | null>(null);
	const dismissNotice = useCallback(
		(id: string) => setNotices((prev) => prev.filter((n) => n.id !== id)),
		[],
	);

	// Dipakai supaya data dari server tidak menimpa perubahan yang sedang dibuat di layar
	const [pending, setPending] = useState(0);
	const unsaved = useRef(0);
	const edits = useRef(0);
	const track = (change: number) => {
		unsaved.current += change;
		setPending(unsaved.current);
	};

	useEffect(() => {
		if (!username) return;
		let stopped = false;
		let running = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let scansVersion: string | null = null;
		let readCount: number | null = null;
		let ratesVersion: string | null | undefined;
		// Waktu pesan terbaru yang sudah diketahui. Waktu, bukan id, supaya pesan lama tidak diumumkan
		// lagi saat pesan sesudahnya dihapus
		let latestMessage: number | undefined;
		let known: Map<string, ReviewStatus> | null = null;

		const notify = (notice: Notice) =>
			setNotices((prev) =>
				[...prev.filter((n) => n.id !== notice.id), notice].slice(-3),
			);

		const announceScans = (data: InspectionRecord[]) => {
			for (const scan of known ? data : []) {
				const before = known?.get(scan.id);
				const open = { href: "/inspection", scanId: scan.id };
				if (before === undefined) {
					if (scan.capturedBy === name) continue;
					const count = allDefects(scan).length;
					notify({
						id: scan.id,
						title: `New scan ${scanName(scan)}`,
						detail: `${scan.stage}, ${count} ${count === 1 ? "finding" : "findings"}, by ${scan.capturedBy}`,
						...open,
					});
				} else if (
					before !== scan.status &&
					scan.capturedBy === name &&
					scan.reviewedBy !== name
				) {
					notify({
						id: scan.id,
						title: `${scanName(scan)} was ${scan.status.toLowerCase()}`,
						detail: `By ${scan.reviewedBy}`,
						...open,
					});
				}
			}
			known = new Map(data.map((scan) => [scan.id, scan.status]));
		};

		const refresh = async () => {
			if (running || stopped) return;
			running = true;
			clearTimeout(timer);
			try {
				const now = await fetchUpdates();
				if (stopped) return;
				setUnreadMessages(now.unread);
				setMessagesVersion(now.messages);
				const latest = now.latest;
				const latestAt = latest ? Date.parse(latest.created_at) : 0;
				if (latest && latestMessage !== undefined && latestAt > latestMessage) {
					notify({
						id: `message-${latest.id}`,
						title: `Message from ${latest.sender_name}`,
						detail: latest.body,
						href: `/messages?to=${latest.sender_id}`,
					});
				}
				latestMessage = Math.max(latestAt, latestMessage ?? 0);

				if (now.read_alerts !== readCount) {
					const read = await fetchReadAlerts();
					if (stopped) return;
					readCount = now.read_alerts;
					setReadAlerts(read);
				}

				// Tarif lebih dulu, supaya scan tidak sempat tampil dengan harga yang salah
				if (now.rates !== ratesVersion) {
					const next = await fetchRates();
					if (stopped) return;
					ratesVersion = now.rates;
					setRates(next);
				}

				if (now.scans !== scansVersion && unsaved.current === 0) {
					const editsBefore = edits.current;
					const data = await fetchInspections(BACKGROUND);
					if (stopped) return;
					// Ada yang diubah selagi memuat: buang hasil ini, coba lagi di putaran berikutnya
					if (unsaved.current === 0 && edits.current === editsBefore) {
						scansVersion = now.scans;
						announceScans(data);
						setInspections(data);
					}
				}
				setLoadState("ready");
			} catch (err) {
				if (stopped) return;
				if (err instanceof SessionEnded) {
					stopped = true;
					setLoadState("ended");
					return;
				}
				console.error("Gagal memperbarui data:", err);
				setLoadState("error");
			} finally {
				running = false;
				if (!stopped) timer = setTimeout(refresh, REFRESH_MS);
			}
		};

		// Tab yang lama tertutup langsung diperbarui begitu dibuka lagi
		const onVisible = () => !document.hidden && void refresh();
		document.addEventListener("visibilitychange", onVisible);
		void refresh();
		return () => {
			stopped = true;
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", onVisible);
			setInspections([]);
			setActiveInspectionId("");
			setNotices([]);
			setUnreadMessages(0);
			setMessagesVersion("");
			setReadAlerts(null);
			setRates(null);
			setLoadState("loading");
		};
	}, [username, name]);

	// --- Kamera: diperiksa di semua halaman, supaya kamera mati cepat ketahuan ---
	const [cameras, setCameras] = useState<CameraStatus | null>(null);
	useEffect(() => {
		if (!username) return;
		let stopped = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let known: Map<string, CameraProblem> | null = null;

		const check = async () => {
			try {
				const next = await fetchCameras();
				if (stopped) return;
				const now = new Map(cameraProblems(next).map((p) => [p.id, p]));
				const news: Notice[] = [];
				if (known) {
					for (const [id, p] of now) {
						if (!known.has(id)) news.push({ ...p, href: "/streams" });
					}
					for (const [id, p] of known) {
						// Selama server video mati, keadaan setiap kamera tidak diketahui
						if (now.has(id) || !next.connected) continue;
						const camera = next.cameras.find((k) => id === `camera-${k.id}`);
						if (camera && !camera.online) continue;
						news.push({ id, title: "CCTV is back", detail: `Solved: ${p.title}.`, href: "/streams" });
					}
				}
				known = now;
				setCameras(next);
				if (news.length > 0) {
					const ids = news.map((n) => n.id);
					setNotices((prev) => [...prev.filter((n) => !ids.includes(n.id)), ...news].slice(-3));
				}
			} catch (err) {
				// Backend yang tidak terjangkau sudah diberitahukan oleh pembaruan data
				if (err instanceof SessionEnded || err instanceof NoCctvAccess) return;
			}
			if (!stopped) timer = setTimeout(check, CAMERA_MS);
		};
		void check();
		return () => {
			stopped = true;
			clearTimeout(timer);
			setCameras(null);
		};
	}, [username]);
	const cameraAlerts = useMemo(() => cameraProblems(cameras), [cameras]);

	// --- Alerts: dihitung dari scan di database; tanda sudah dibaca disimpan per akun ---
	const alerts = useMemo(
		() => (readAlerts ? buildAlerts(inspections, name, readAlerts) : []),
		[inspections, name, readAlerts],
	);

	// --- State lain ---
	const [activeSide, setActiveSide] = useState<ContainerSide>("REAR");
	const [activeViewMode, setActiveViewMode] = useState<ViewMode>("markers");

	/* ---------------- Tarif ---------------- */

	const rateVersions = useMemo(
		() => new Map(rates?.versions.map((v) => [v.id, v])),
		[rates],
	);
	const rateCard = rates?.versions.find((v) => v.active)?.card ?? DEFAULT_RATE_CARD;
	const rateVersionOf = (scan: InspectionRecord | undefined) =>
		rateVersions.get(scan?.rateVersionId ?? "");
	const rateCardOf = (scan: InspectionRecord | undefined) =>
		rateVersionOf(scan)?.card ?? rateCard;

	const activeInspection = useMemo(
		() => inspections.find((item) => item.id === activeInspectionId),
		[inspections, activeInspectionId],
	);

	const unreadAlertsCount = useMemo(
		() => alerts.filter((a) => !a.read).length + cameraAlerts.length,
		[alerts, cameraAlerts],
	);

	/* ---------------- Alerts ---------------- */

	const markRead = (items: AlertEvent[]) => {
		const unread = items.filter((a) => !a.read);
		if (unread.length === 0) return;
		const ids = unread.map((a) => a.id);
		setReadAlerts((prev) => new Set([...(prev ?? []), ...ids]));
		void saveReadAlerts(unread).then((ok) => {
			if (ok) return;
			setReadAlerts((prev) => new Set([...(prev ?? [])].filter((id) => !ids.includes(id))));
			setSaveError("The alerts could not be marked as read.");
		});
	};
	const markAlertRead = (id: string) => markRead(alerts.filter((a) => a.id === id));
	const markAllAlertsRead = () => markRead(alerts);

	/* ---------------- Inspection mutations ---------------- */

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
		track(1);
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
				track(-1);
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
		if (waiting.current.size > 0) track(-1);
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
	) => {
		edits.current += 1;
		setInspections((prev) =>
			prev.map((item) => (item.id === id ? change(item) : item)),
		);
	};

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

	/** Isi terbaru, untuk memastikan scan tidak berubah selama orang membaca pertanyaannya. */
	const latest = useRef(inspections);
	useEffect(() => {
		latest.current = inspections;
	}, [inspections]);

	const updateInspectionStatus = async (id: string, status: ReviewStatus) => {
		const scan = openScan(id);
		if (!scan || scan.status === status) return;
		if (status === "Approved" && !scan.containerId) {
			setSaveError("The camera could not read the container number. Fill it in before approving.");
			return;
		}
		// Saran yang belum diputuskan ikut disimpan, supaya isi bukti tidak berubah lagi nanti
		const undecided =
			status === "Approved"
				? allDefects(scan)
						.filter((d) => !d.review)
						.map((d) => ({
							...d,
							...suggestedAge(d),
							review: decisionOf(scan, d),
						}))
				: [];
		const holes = undecided.filter((d) => needsConfirming({ ...d, review: undefined })).length;
		if (status === "Approved") {
			const yes = await ask({
				title: `Approve ${scan.containerId}?`,
				body:
					"The scan is locked afterwards and cannot be changed." +
					(undecided.length > 0
						? ` The suggested decision is used for ${undecided.length} ${undecided.length === 1 ? "finding" : "findings"} nobody has decided on.`
						: "") +
					(holes > 0
						? ` ${holes} possible ${holes === 1 ? "hole was" : "holes were"} not confirmed and will not be charged. Confirm in Entry vs exit first if it is real.`
						: ""),
				confirm: "Approve scan",
			});
			if (!yes) return;
			const now = latest.current.find((item) => item.id === id);
			if (JSON.stringify(now) !== JSON.stringify(scan)) {
				setSaveError("The scan changed while you were deciding. Check it again, then approve.");
				return;
			}
		}
		flushDefects();
		const decided = new Map(undecided.map((d) => [d.id, d]));
		showChange(id, (item) => ({
			...item,
			status,
			reviewedBy: session?.name ?? "",
			reviewedAt: new Date().toLocaleString("en-GB", {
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

	const deleteInspection = async (id: string) => {
		setSaveError("");
		const scan = inspections.find((item) => item.id === id);
		if (!scan) return;
		const approved = scan.status === "Approved" ? ` It was already approved${scan.reviewedBy ? ` by ${scan.reviewedBy}` : ""}, so its survey report disappears too.` : "";
		const yes = await ask({
			title: `Delete ${scanName(scan)}?`,
			body: `The ${scan.stage.toLowerCase()} scan from ${scan.surveyDate} disappears from every page, for everyone. It is no longer used for comparison, and it cannot be brought back here.${approved}`,
			confirm: "Delete scan",
		});
		if (!yes) return;
		flushDefects();
		edits.current += 1;
		setInspections((prev) => prev.filter((item) => item.id !== id));
		void save(() => removeInspection(id));
	};

	const decisionOf = (scan: InspectionRecord, d: DefectItem) => {
		const { tolerated, billable } = reviewOf(d, rateCardOf(scan).measure);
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
		const scan = openScan(inspectionId);
		if (!scan) return false;
		return save(async () => {
			const saved = await saveMarker(inspectionId, defect, scan.captures[side], scan.isoCode);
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
		if (waiting.current.size === 0) track(1);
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
							areaCm2: resolveAreaCm2(d, cap, inspection.isoCode) || d.areaCm2,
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
		edits.current += 1;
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
			const area = resolveAreaCm2(d, capture, inspection.isoCode);
			areaCm2 += area;
			cost += calculateDefectCost({ ...d, areaCm2: area }, rateCardOf(inspection));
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
				const area = resolveAreaCm2(d, capture, inspection.isoCode);
				totalAreaCm2 += area;
				totalCost += calculateDefectCost({ ...d, areaCm2: area }, rateCardOf(inspection));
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
				notices,
				dismissNotice,
				unreadMessages,
				messagesVersion,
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
				cameras,
				cameraAlerts,
				alerts,
				unreadAlertsCount,
				markAlertRead,
				markAllAlertsRead,
				rates,
				setRates,
				rateCard,
				rateVersionOf,
				rateCardOf,
				updateInspectionStatus,
				deleteInspection,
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
