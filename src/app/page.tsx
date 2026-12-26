"use client";

import React, { useEffect, useId, useMemo, useState } from "react";
import Link from "next/link";
import {
	AlertTriangle,
	Check,
	FileText,
	GitCompare,
	MessageSquare,
	ImageOff,
	Maximize2,
	Minimize2,
	Pencil,
	Plus,
	ShieldAlert,
} from "lucide-react";
import { useScanner } from "@/context/ScannerContext";
import { useSession } from "@/lib/auth";
import { ConditionSummary } from "@/components/Condition";
import { findPreviousScan, scanName } from "@/lib/pairing";
import { ContainerViewport } from "@/components/ContainerViewport";
import { CountUp } from "@/components/CountUp";
import {
	Box,
	ContainerMark,
	NoScans,
	RiskChip,
	StatusTag,
	btn,
	field,
	fieldInline,
	panel,
} from "@/components/ui";
import {
	CameraCapture,
	ContainerSide,
	DefectType,
	SeverityLevel,
	ViewMode,
} from "@/types/cdd";
import {
	HEAT_INTENSITY,
	MARKABLE_TYPES,
	SEVERITY_ORDER,
	SEVERITY_WORD,
	defectLabel,
	typeWord,
} from "@/lib/damage-review";
import {
	calculateDefectCost,
	describeIso,
	formatCurrency,
	validateIso6346,
} from "@/lib/iso6346";
import {
	assessMeasured,
	estimateAreaCm2,
	estimateLengthCm,
	showsLength,
	takesDepth,
} from "@/lib/measure";

const VIEW_MODES: { id: ViewMode; label: string }[] = [
	{ id: "markers", label: "Damage" },
	{ id: "raw", label: "Photo" },
	{ id: "heatmap", label: "Heat map" },
	{ id: "cost", label: "Repair cost" },
	{ id: "quad", label: "All four" },
];

const SIDES: ContainerSide[] = ["LEFT", "TOP", "RIGHT", "REAR"];
const SIDE_LABEL: Record<ContainerSide, string> = {
	LEFT: "Left",
	TOP: "Roof",
	RIGHT: "Right",
	REAR: "Rear end",
};

const hasPhoto = (capture?: CameraCapture | null): capture is CameraCapture =>
	Boolean(capture?.imageUrl);

function NoPhoto({
	className = "",
	label = "No photo",
}: {
	className?: string;
	label?: string;
}) {
	return (
		<div
			className={`flex flex-col items-center justify-center gap-1 text-xs text-white/60 ${className}`}>
			<ImageOff className='w-4 h-4' aria-hidden='true' />
			{label}
		</div>
	);
}

function Crop({
	capture,
	box,
	fallback,
}: {
	capture: CameraCapture;
	box?: { x: number; y: number; w: number; h: number };
	fallback: string;
}) {
	const clipId = useId();
	const W = capture.width;
	const H = capture.height;
	const r =
		box && W && H && capture.imageUrl
			? {
					x: ((box.x - 0.6) / 100) * W,
					y: ((box.y - 0.6) / 100) * H,
					w: ((box.w + 1.2) / 100) * W,
					h: ((box.h + 1.2) / 100) * H,
				}
			: null;
	const vertical = r ? r.h > r.w : false;
	return (
		<div
			className={`${vertical ? "h-40" : "h-14"} rounded-md overflow-hidden bg-stage border border-line flex items-center justify-center`}>
			{r ? (
				<svg
					role='img'
					aria-label={`Camera crop of ${fallback}`}
					className='w-full h-full'
					preserveAspectRatio='xMidYMid meet'
					viewBox={`${r.x} ${r.y} ${r.w} ${r.h}`}>
					<defs>
						<clipPath id={clipId}>
							<rect x={r.x} y={r.y} width={r.w} height={r.h} />
						</clipPath>
					</defs>
					<image
						href={capture.imageUrl}
						width={W}
						height={H}
						clipPath={`url(#${clipId})`}
					/>
				</svg>
			) : (
				<span className='font-display font-bold text-white'>{fallback}</span>
			)}
		</div>
	);
}

function Row({
	label,
	children,
	strong = false,
}: {
	label: string;
	children: React.ReactNode;
	strong?: boolean;
}) {
	return (
		<div className='flex items-baseline justify-between gap-4 py-2 border-b border-line last:border-0 text-sm'>
			<dt className='text-ink-3 shrink-0'>{label}</dt>
			<dd
				className={`text-right ${strong ? "font-semibold text-ink" : "text-ink"}`}>
				{children}
			</dd>
		</div>
	);
}

export default function GateInspectionPage() {
	const {
		inspections,
		loadState,
		activeInspection,
		setActiveInspectionId,
		activeSide,
		setActiveSide,
		activeViewMode,
		setActiveViewMode,
		rateCardOf,
		updateInspectionStatus,
		updateInspectionOcr,
		deleteDefect,
		updateDefect,
		addDefect,
		getInspectionTotals,
		getSideTotals,
		saving,
	} = useScanner();
	const session = useSession();
	const rateCard = rateCardOf(activeInspection);

	/* ================================================================ */
	/* 1. SEMUA HOOKS DI ATAS — urutan sama setiap render               */
	/* ================================================================ */

	const [editingOcr, setEditingOcr] = useState(false);
	const [ocrDraftId, setOcrDraftId] = useState("");
	const [ocrDraftIso, setOcrDraftIso] = useState("");
	const [ocrDraftPlate, setOcrDraftPlate] = useState("");
	const [hitlMode, setHitlMode] = useState(false);
	const [cameraFull, setCameraFull] = useState(false);
	const [drawWhere, setDrawWhere] = useState<string | null>(null);
	const [draft, setDraft] = useState<{
		where: string;
		box: { x: number; y: number; w: number; h: number };
	} | null>(null);
	const [draftType, setDraftType] = useState<DefectType>("DENT");
	const [draftSeverity, setDraftSeverity] = useState<SeverityLevel>("MINOR");
	const [draftNew, setDraftNew] = useState(true);
	const [draftLength, setDraftLength] = useState<string | null>(null);
	const [draftDepth, setDraftDepth] = useState("");
	const [draftToMetal, setDraftToMetal] = useState(false);

	useEffect(() => {
		if (!cameraFull) return;
		const onKey = (e: KeyboardEvent) =>
			e.key === "Escape" && setCameraFull(false);
		window.addEventListener("keydown", onKey);
		const prev = document.body.style.overflow;
		document.body.style.overflow = "hidden";
		return () => {
			window.removeEventListener("keydown", onKey);
			document.body.style.overflow = prev;
		};
	}, [cameraFull]);

	/* ================================================================ */
	/* 2. NULL-SAFE COMPUTED VALUES (pakai optional chaining)           */
	/* ================================================================ */

	const activeCapture: CameraCapture | undefined =
		activeInspection?.captures?.[activeSide];
	const activeHasPhoto = hasPhoto(activeCapture);

	const ocrCapture: CameraCapture = useMemo(() => {
		if (!activeInspection?.captures)
			return activeCapture ?? ({} as CameraCapture);
		return (
			SIDES.map((s) => activeInspection.captures[s]).find((c) => c?.ocrBbox) ??
			activeCapture ??
			({} as CameraCapture)
		);
	}, [activeInspection, activeCapture]);

	const isoValidation = useMemo(
		() => validateIso6346(activeInspection?.containerId ?? ""),
		[activeInspection?.containerId],
	);

	const totals = useMemo(
		() =>
			activeInspection
				? getInspectionTotals(activeInspection)
				: {
						totalAreaCm2: 0,
						totalCost: 0,
						totalDefects: 0,
						newDefectsCount: 0,
					},
		[activeInspection, getInspectionTotals],
	);

	const sealProblem =
		activeInspection?.sealStatus === "Tampered" ||
		activeInspection?.sealStatus === "Damaged" ||
		activeInspection?.sealStatus === "Missing";

	const ocrWasRead = (activeInspection?.ocrConfidence ?? 0) > 0;

	const here = activeInspection ? `${activeInspection.id}:${activeSide}` : "";

	// Setelah Approve, scan jadi bukti dan database menolak perubahan
	const locked = activeInspection?.status === "Approved";
	const editing = hitlMode && !locked;
	const previousScan = findPreviousScan(activeInspection, inspections);
	// All four memakai panel yang lebih lebar supaya keempat gambarnya besar
	const quad = activeViewMode === "quad";
	const wideCapture =
		activeCapture?.width && activeCapture?.height
			? activeCapture.width / activeCapture.height > 2.5
			: false;
	const drawing = editing && drawWhere === here;
	const activeDraft = editing && draft?.where === here ? draft : null;

	const draftAutoLength =
		activeDraft && activeCapture
			? estimateLengthCm(activeDraft.box, activeCapture, activeInspection.isoCode)
			: 0;

	const draftLengthCm =
		draftLength === null || draftLength === ""
			? draftAutoLength
			: Math.max(0, Number(draftLength));

	const draftDepthMm =
		takesDepth(draftType) && draftDepth !== ""
			? Math.max(0, Number(draftDepth))
			: undefined;

	const draftSize = {
		type: draftType,
		lengthCm: draftLengthCm,
		depthMm: draftDepthMm,
		toMetal: draftType === "SCRATCH" ? draftToMetal : undefined,
	};

	const draftMeasured = activeDraft
		? assessMeasured(draftSize, rateCard.measure)
		: null;

	const draftFinalSeverity = draftMeasured?.severity ?? draftSeverity;

	/* ================================================================ */
	/* 3. EARLY RETURN SETELAH SEMUA HOOKS                              */
	/* ================================================================ */

	if (inspections.length === 0) return <NoScans state={loadState} />;

	/* ================================================================ */
	/* 4. HANDLERS (setelah early return, aman pakai activeInspection)  */
	/* ================================================================ */

	const startEditOcr = () => {
		setOcrDraftId(activeInspection.containerId);
		setOcrDraftIso(activeInspection.isoCode);
		setOcrDraftPlate(activeInspection.trailerPlate);
		setEditingOcr(true);
	};

	const saveEditOcr = () => {
		updateInspectionOcr(
			activeInspection.id,
			ocrDraftId,
			ocrDraftIso,
			ocrDraftPlate,
		);
		setEditingOcr(false);
	};

	const startDrawing = () => {
		setDraft(null);
		setDrawWhere(here);
	};

	const cancelDraft = () => {
		setDraft(null);
		setDrawWhere(null);
	};

	const saveDraft = async () => {
		if (!activeDraft || !activeCapture) return;
		const { box } = activeDraft;
		const severity = draftFinalSeverity;
		const allMarkers = SIDES.flatMap(
			(s) =>
				activeInspection.captures[s]?.defects.map((d) => d.markerNumber) ?? [],
		);
		const cx = box.x + box.w / 2;
		const saved = await addDefect(activeInspection.id, activeSide, {
			id: `manual-${activeInspection.id}-${Math.max(0, ...allMarkers) + 1}`,
			markerNumber: Math.max(0, ...allMarkers) + 1,
			type: draftType,
			label: defectLabel(draftType, severity),
			severity,
			side: activeSide,
			panelSection: Math.min(6, Math.max(1, Math.ceil(cx / (100 / 6)))),
			areaCm2: estimateAreaCm2(box, activeCapture, activeInspection.isoCode),
			lengthCm: draftSize.lengthCm,
			depthMm: draftSize.depthMm,
			toMetal: draftSize.toMetal,
			confidence: 1,
			isNewDamage: draftNew,
			age: draftNew ? "NEW" : "EXISTING",
			bbox: box,
			hotspot: {
				cx,
				cy: box.y + box.h / 2,
				r: Math.min(12, Math.max(2.5, Math.max(box.w, box.h) * 0.9)),
				intensity: HEAT_INTENSITY[severity],
			},
		});
		// Kalau gagal, kotaknya tetap ada supaya bisa dicoba lagi
		if (saved) cancelDraft();
	};

	/* ================================================================ */
	/* 5. RENDER                                                        */
	/* ================================================================ */

	return (
		<div className='space-y-5'>
			<h1 className='font-display text-2xl font-semibold'>
				Gate inspection
			</h1>

			{/* The container at the gate */}
			<section
				className={`${panel} px-5 py-4 flex flex-wrap items-center justify-between gap-x-8 gap-y-4`}>
				<div className='flex flex-wrap items-center gap-x-8 gap-y-3'>
					<div>
						<ContainerMark id={activeInspection.containerId} size='lg' />
						<div className='mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-2'>
							<span>{describeIso(activeInspection)}</span>
							<span>{activeInspection.stage}</span>
							<span>{activeInspection.gateName}</span>
						</div>
					</div>
					<div className='flex flex-col items-start gap-2'>
						<RiskChip risk={activeInspection.riskLevel} />
						<StatusTag status={activeInspection.status} />
					</div>
				</div>

				<div className='flex flex-wrap items-center gap-2'>
					<label className='sr-only' htmlFor='insp-select'>
						Switch inspection
					</label>
					<select
						id='insp-select'
						value={activeInspection.id}
						onChange={(e) => setActiveInspectionId(e.target.value)}
						className={`${fieldInline} w-full sm:w-64`}>
						{inspections.map((insp) => (
							<option key={insp.id} value={insp.id}>
								{scanName(insp)}, {insp.stage}, {insp.status === "To Be Reviewed" ? "Needs review" : insp.status}, {insp.surveyDate}
							</option>
						))}
					</select>
					<Link
						href={`/compare?id=${activeInspection.id}`}
						className={btn.secondary}>
						<GitCompare className='w-4 h-4' />
						Compare scans
					</Link>
					<Link
						href={`/messages?${activeInspection.automatic ? "" : `to=${activeInspection.capturedById}&`}scan=${activeInspection.id}`}
						className={btn.secondary}>
						<MessageSquare className='w-4 h-4' />
						Message about this scan
					</Link>
					<Link
						href={`/reports?id=${activeInspection.id}`}
						className={btn.primary}>
						<FileText className='w-4 h-4' />
						Open survey report
					</Link>
				</div>
			</section>

			{previousScan && <ConditionSummary before={previousScan} after={activeInspection} />}

			<div className='grid grid-cols-1 stagger xl:grid-cols-12 gap-5 [&>*]:min-w-0'>
				{/* LEFT — identity, condition, decision */}
				<div
					className={`flex flex-col gap-5 ${quad ? "order-last xl:col-span-12 xl:flex-row xl:items-start xl:[&>*]:flex-1" : "xl:col-span-3"}`}>
					<Box
						title='What the camera read'
						action={
							locked ? null : !editingOcr ? (
								<button
									type='button'
									onClick={startEditOcr}
									className={`${btn.ghost} -mr-2`}>
									<Pencil className='w-3.5 h-3.5' />
									Correct
								</button>
							) : (
								<button
									type='button'
									onClick={saveEditOcr}
									className={`${btn.ghost} -mr-2 text-harbor font-semibold`}>
									<Check className='w-4 h-4' />
									Save
								</button>
							)
						}>
						{editingOcr && !locked ? (
							<div className='space-y-2'>
								<label className='block text-sm text-ink-2'>
									Container number
									<input
										value={ocrDraftId}
										onChange={(e) => setOcrDraftId(e.target.value)}
										className={`${field} mt-1`}
									/>
								</label>
								<div className='grid grid-cols-2 gap-2'>
									<label className='block text-sm text-ink-2'>
										ISO code
										<input
											value={ocrDraftIso}
											onChange={(e) => setOcrDraftIso(e.target.value)}
											className={`${field} mt-1`}
										/>
									</label>
									<label className='block text-sm text-ink-2'>
										Trailer plate
										<input
											value={ocrDraftPlate}
											onChange={(e) => setOcrDraftPlate(e.target.value)}
											className={`${field} mt-1`}
										/>
									</label>
								</div>
							</div>
						) : (
							<>
								<div className='grid grid-cols-[1fr_4rem] gap-2'>
									<Crop
										capture={ocrCapture}
										box={ocrCapture.ocrBbox}
										fallback={activeInspection.containerId}
									/>
									<Crop
										capture={ocrCapture}
										box={ocrCapture.isoBbox}
										fallback={activeInspection.isoCode}
									/>
								</div>
								<p
									className={`mt-2 text-sm ${isoValidation.isCheckDigitValid ? "text-ink-2" : "text-signal-700 font-medium"}`}>
									{isoValidation.isCheckDigitValid
										? ocrWasRead
											? `Check digit matches. Read with ${Math.round(activeInspection.ocrConfidence * 100)}% confidence.`
											: "Check digit matches."
										: `Check digit should be ${isoValidation.expectedCheckDigit ?? "?"}. Compare with the photo before approving.`}
								</p>
								<dl className='mt-2'>
									<Row label='Trailer'>
										<span className='font-display text-base font-bold'>
											{activeInspection.trailerPlate || "Not recorded"}
										</span>
									</Row>
									<Row label='Seal'>
										<span
											className={`inline-flex items-center gap-1.5 font-semibold ${sealProblem ? "text-stop" : ""}`}>
											{sealProblem && <ShieldAlert className='w-4 h-4' />}
											{activeInspection.sealStatus === "N/A"
												? "Not checked"
												: activeInspection.sealStatus}
										</span>
									</Row>
									<Row label='Hazmat placard' strong>
										{activeInspection.hazmatStatus === "N/A"
											? "Not checked"
											: activeInspection.hazmatStatus}
									</Row>
								</dl>
							</>
						)}
					</Box>

					<Box title='Damage and repair' className='flex-1'>
						<dl>
							<Row label='Findings, all sides' strong>
								{totals.totalDefects}
								{totals.newDefectsCount > 0 && (
									<span className='ml-1.5 text-harbor'>
										{totals.newDefectsCount} new
									</span>
								)}
							</Row>
							<Row label='Damaged area' strong>
								{totals.totalAreaCm2.toLocaleString("en-US", {
									maximumFractionDigits: 0,
								})}{" "}
								cm²
							</Row>
						</dl>
						<div className='mt-3 rounded-md border border-harbor/30 bg-gradient-to-br from-harbor-100 to-harbor-50 px-4 py-3'>
							<div className='text-sm text-harbor-700'>Repair estimate</div>
							<div className='font-display text-[2rem] leading-tight font-semibold text-ink'>
								<CountUp
									value={totals.totalCost}
									format={(n) => formatCurrency(n, rateCard.currency)}
								/>
							</div>
						</div>
						{session?.supervisor ? (
							<div className='mt-4 grid grid-cols-2 gap-2'>
								<button
									type='button'
									onClick={() =>
										updateInspectionStatus(activeInspection.id, "Approved")
									}
									className={btn.primary}
									disabled={activeInspection.status === "Approved"}>
									<Check className='w-4 h-4' />
									{activeInspection.status === "Approved"
										? "Approved"
										: "Approve"}
								</button>
								<button
									type='button'
									onClick={() =>
										updateInspectionStatus(activeInspection.id, "Flagged")
									}
									disabled={locked || activeInspection.status === "Flagged"}
									className={`${btn.secondary} hover:border-stop hover:text-stop`}>
									<AlertTriangle className='w-4 h-4' />
									{activeInspection.status === "Flagged" ? "Flagged" : "Flag"}
								</button>
							</div>
						) : (
							<p className='mt-4 text-sm text-ink-2'>
								{activeInspection.status === "To Be Reviewed"
									? "Waiting for a supervisor to approve or flag this scan."
									: `${activeInspection.status}${activeInspection.reviewedBy ? ` by ${activeInspection.reviewedBy}` : ""}.`}
							</p>
						)}
					</Box>
				</div>

				{/* CENTER — the selected camera */}
				<Box
					className={
						cameraFull
							? "panel-full fixed inset-0 z-50 !rounded-none flex flex-col"
							: `flex flex-col ${quad ? "xl:col-span-9" : "xl:col-span-6"}`
					}
					bodyClassName={`p-4 flex-1 flex flex-col ${cameraFull ? "overflow-y-auto" : ""}`}
					title={`${SIDE_LABEL[activeSide]} camera`}
					action={
						<>
							{activeViewMode === "markers" && activeHasPhoto && !locked && (
								<>
									{hitlMode && !drawing && !activeDraft && (
										<button
											type='button'
											onClick={startDrawing}
											className={btn.ghost}>
											<Plus className='w-4 h-4' />
											Add marker
										</button>
									)}
									<label className='inline-flex items-center gap-2 text-sm text-ink-2 cursor-pointer'>
										<input
											type='checkbox'
											checked={hitlMode}
											onChange={(e) => setHitlMode(e.target.checked)}
											className='w-4 h-4 accent-harbor'
										/>
										Edit markers
									</label>
								</>
							)}
							<button
								type='button'
								onClick={() => setCameraFull((v) => !v)}
								className={btn.secondary}
								aria-pressed={cameraFull}>
								{cameraFull ? (
									<Minimize2 className='w-4 h-4' />
								) : (
									<Maximize2 className='w-4 h-4' />
								)}
								{cameraFull ? "Exit full screen" : "Full screen"}
							</button>
						</>
					}>
					<div
						className='flex-1 flex flex-col w-full mx-auto'
						style={
							cameraFull
								? {
										maxWidth:
											quad
												? wideCapture
													? undefined
													: "calc((100vh - 13rem) * 1.78)"
												: `calc((100vh - 15rem) * ${Math.max(
														activeCapture?.width && activeCapture?.height
															? activeCapture.width / activeCapture.height
															: 16 / 9,
														16 / 9,
													)})`,
									}
								: undefined
						}>
						<div
							role='tablist'
							aria-label='View'
							className='mb-3 flex w-full overflow-x-auto rounded-md bg-yard p-1 [&>button]:shrink-0'>
							{VIEW_MODES.map((m) => {
								const active = activeViewMode === m.id;
								return (
									<button
										key={m.id}
										type='button'
										role='tab'
										aria-selected={active}
										onClick={() => setActiveViewMode(m.id)}
										className={`flex-1 px-3 h-8 rounded text-sm transition ${active ? "btn-primary font-semibold" : "text-ink-2 hover:text-ink"}`}>
										{m.label}
									</button>
								);
							})}
						</div>

						{activeViewMode === "markers" && drawing && (
							<div className='mb-3 flex items-center justify-between gap-3 rounded-md border border-harbor bg-harbor-50 px-3 py-2 text-sm text-harbor-700'>
								<span>Drag on the photo to draw a box around the damage.</span>
								<button
									type='button'
									onClick={cancelDraft}
									className={btn.ghost}>
									Cancel
								</button>
							</div>
						)}
						{activeViewMode === "markers" && activeDraft && (
							<div className='mb-3 rounded-md border border-harbor bg-harbor-50 p-3'>
								<div className='flex flex-wrap items-end gap-3'>
									<label className='text-sm'>
										<span className='block mb-1 text-ink-2'>Type</span>
										<select
											value={draftType}
											onChange={(e) =>
												setDraftType(e.target.value as DefectType)
											}
											className={fieldInline}>
											{MARKABLE_TYPES.map((t) => (
												<option key={t} value={t}>
													{typeWord(t)}
												</option>
											))}
										</select>
									</label>
									<label className='text-sm'>
										<span className='block mb-1 text-ink-2'>How bad</span>
										<select
											value={draftFinalSeverity}
											onChange={(e) =>
												setDraftSeverity(e.target.value as SeverityLevel)
											}
											disabled={Boolean(draftMeasured)}
											title={
												draftMeasured
													? `Set by the ${draftMeasured.basis}`
													: undefined
											}
											className={`${fieldInline} disabled:bg-yard disabled:text-ink-2`}>
											{SEVERITY_ORDER.map((s) => (
												<option key={s} value={s}>
													{SEVERITY_WORD[s][0].toUpperCase() +
														SEVERITY_WORD[s].slice(1)}
												</option>
											))}
										</select>
									</label>
									<label className='h-9 inline-flex items-center gap-2 text-sm text-ink cursor-pointer'>
										<input
											type='checkbox'
											checked={draftNew}
											onChange={(e) => setDraftNew(e.target.checked)}
											className='w-4 h-4 accent-harbor'
										/>
										New since entry
									</label>
								</div>
								{(showsLength(draftType) || takesDepth(draftType)) && (
									<div className='mt-3 pt-3 border-t border-harbor/20 flex flex-wrap items-end gap-3'>
										{showsLength(draftType) && (
											<label className='text-sm'>
												<span className='block mb-1 text-ink-2'>Length</span>
												<span className='relative inline-block'>
													<input
														type='number'
														min={0}
														step={0.5}
														value={draftLength ?? draftAutoLength}
														onChange={(e) => setDraftLength(e.target.value)}
														className={`${fieldInline} w-28 pr-9`}
													/>
													<span className='absolute right-3 top-1/2 -translate-y-1/2 text-ink-3'>
														cm
													</span>
												</span>
											</label>
										)}
										{draftType === "SCRATCH" && (
											<label className='h-9 inline-flex items-center gap-2 text-sm text-ink cursor-pointer'>
												<input
													type='checkbox'
													checked={draftToMetal}
													onChange={(e) => setDraftToMetal(e.target.checked)}
													className='w-4 h-4 accent-harbor'
												/>
												Down to bare metal
											</label>
										)}
										{takesDepth(draftType) && (
											<label className='text-sm'>
												<span className='block mb-1 text-ink-2'>Depth</span>
												<span className='relative inline-block'>
													<input
														type='number'
														min={0}
														placeholder='Not measured'
														value={draftDepth}
														onChange={(e) => setDraftDepth(e.target.value)}
														className={`${fieldInline} w-36 pr-10`}
													/>
													<span className='absolute right-3 top-1/2 -translate-y-1/2 text-ink-3'>
														mm
													</span>
												</span>
											</label>
										)}
										<p className='text-xs text-ink-3 max-w-xs leading-snug pb-1'>
											{takesDepth(draftType)
												? "Photos cannot show depth. Measure it with a straight edge and gauge; leave it empty to price by area."
												: "Estimated from the box. Type over it if you measured on the container."}
										</p>
									</div>
								)}
								<div className='mt-3 flex flex-wrap items-center justify-end gap-2'>
									<span className='text-sm text-ink-3 mr-auto'>
										About{" "}
										{Math.round(
											estimateAreaCm2(
												activeDraft.box,
												activeCapture ?? {},
												activeInspection.isoCode,
											),
										).toLocaleString("en-US")}{" "}
										cm²
										{", "}
										<strong className='font-semibold text-ink'>
											{formatCurrency(
												calculateDefectCost(
													{
														...draftSize,
														areaCm2: estimateAreaCm2(
															activeDraft.box,
															activeCapture ?? {},
															activeInspection.isoCode,
														),
														severity: draftFinalSeverity,
													} as Parameters<typeof calculateDefectCost>[0],
													rateCard,
												),
												rateCard.currency,
											)}
										</strong>
										{draftMeasured
											? ` (${draftMeasured.belowMinimum ? "normal wear, " : ""}${draftMeasured.reason})`
											: ""}
									</span>
									<button
										type='button'
										onClick={startDrawing}
										className={btn.ghost}>
										Redraw
									</button>
									<button
										type='button'
										onClick={cancelDraft}
										className={btn.secondary}>
										Cancel
									</button>
									<button
										type='button'
										onClick={saveDraft}
										disabled={saving}
										className={btn.primary}>
										<Check className='w-4 h-4' />
										Save marker
									</button>
								</div>
							</div>
						)}

						{activeHasPhoto && activeCapture ? (
							<ContainerViewport
								capture={activeCapture}
								containerId={activeInspection.containerId}
								isoCode={activeInspection.isoCode}
								trailerPlate={activeInspection.trailerPlate}
								viewMode={activeViewMode}
								rateCard={rateCard}
								editable={editing}
								onDeleteDefect={(defectId) =>
									deleteDefect(activeInspection.id, activeSide, defectId)
								}
								onUpdateDefect={(defectId, patch) =>
									updateDefect(activeInspection.id, activeSide, defectId, patch)
								}
								expanded={cameraFull}
								drawing={drawing}
								onDrawn={(box) => {
									setDraft({ where: here, box });
									setDrawWhere(null);
									setDraftLength(null);
								}}
								draft={activeDraft?.box ?? null}
							/>
						) : (
							<div className='rounded-md bg-stage aspect-[4/3] flex items-center justify-center'>
								<div className='text-center px-6'>
									<ImageOff
										className='w-8 h-8 mx-auto text-white/50'
										aria-hidden='true'
									/>
									<p className='mt-3 font-semibold text-white'>
										No {SIDE_LABEL[activeSide].toLowerCase()} photo yet
									</p>
									<p className='mt-1 text-sm text-white/60'>
										Add one from Upload photos and choose this side.
									</p>
								</div>
							</div>
						)}

						<div className='mt-auto pt-4'>
							<div className='rounded-md bg-yard px-3 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm text-ink-2'>
								<span className='font-medium text-ink'>Marker colours</span>
								<span className='inline-flex items-center gap-1.5'>
									<span className='w-3 h-3 rounded-sm bg-[#e0301e]' />
									Hole, seal, major
								</span>
								<span className='inline-flex items-center gap-1.5'>
									<span className='w-3 h-3 rounded-sm bg-[#f26a1b]' />
									Dent, crack, bend
								</span>
								<span className='inline-flex items-center gap-1.5'>
									<span className='w-3 h-3 rounded-sm bg-[#14b8d4]' />
									Rust
								</span>
								<span className='inline-flex items-center gap-1.5'>
									<span className='w-3 h-3 rounded-sm bg-[#facc15]' />
									Scratch, stain
								</span>
							</div>
							{activeSide === "REAR" &&
								activeHasPhoto &&
								activeViewMode !== "quad" && (
									<div className='mt-2 rounded-md bg-yard px-3 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm text-ink-2'>
										<span className='font-medium text-ink'>
											Door locking bars
										</span>
										<span className='inline-flex items-center gap-1.5'>
											<span className='w-1 h-4 rounded-sm bg-[#00c800]' />
											Straight (LURUS)
										</span>
										<span className='inline-flex items-center gap-1.5'>
											<span className='w-1 h-4 rounded-sm bg-[#ffc800]' />
											Check manually (CEK MANUAL)
										</span>
										<span className='inline-flex items-center gap-1.5'>
											<span className='w-1 h-4 rounded-sm bg-[#ff0000]' />
											Bent (BENGKOK)
										</span>
										<span className='basis-full text-xs text-ink-3'>
											Bars are lines on the photo and are not counted as
											findings. A bar without a line was not checked.
										</span>
									</div>
								)}
						</div>
					</div>
				</Box>

				{/* RIGHT — other angles, record details, queue */}
				<div className='xl:col-span-3 flex flex-col gap-5'>
					<Box title='Portal cameras' bodyClassName='p-3'>
						<div className='grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 gap-2.5'>
							{SIDES.map((side) => {
								const cap = activeInspection.captures[side];
								const sideStat = getSideTotals(activeInspection, side);
								const isSelected = activeSide === side;
								const hasNew =
									cap?.defects?.some((d) => d.isNewDamage) ?? false;
								const photoReady = hasPhoto(cap);

								return (
									<button
										key={side}
										type='button'
										onClick={() => setActiveSide(side)}
										aria-pressed={isSelected}
										className={`group w-full text-left rounded-md overflow-hidden bg-paper border-2 btn-press transition ${
											isSelected
												? "border-harbor"
												: "border-line hover:border-line-strong"
										}`}>
										<div className='relative aspect-[4/3] overflow-hidden bg-stage'>
											{photoReady ? (
												<img
													src={cap.imageUrl}
													alt={`${SIDE_LABEL[side]} camera`}
													className={`absolute inset-0 w-full h-full transition-transform duration-500 ease-gate group-hover:scale-110 ${cap.width && cap.height && cap.width / cap.height > 2 ? "object-contain" : "object-cover"}`}
												/>
											) : (
												<NoPhoto className='absolute inset-0' />
											)}
											{sideStat.count > 0 && (
												<span
													className={`absolute top-1.5 right-1.5 h-5 min-w-5 px-1 rounded text-xs font-bold flex items-center justify-center ${
														hasNew
															? "bg-brand text-white"
															: "bg-paper text-ink"
													}`}
													title={
														hasNew
															? "Includes new damage"
															: "Pre-existing damage only"
													}>
													{sideStat.count}
												</span>
											)}
										</div>
										<div
											className={`px-2 py-1.5 leading-tight ${isSelected ? "bg-harbor-50" : ""}`}>
											<span
												className={`block text-sm font-semibold ${isSelected ? "text-harbor" : "text-ink"}`}>
												{SIDE_LABEL[side]}
											</span>
											<span className='block text-xs text-ink-2 mt-0.5'>
												{!photoReady
													? "No photo"
													: sideStat.count === 0
														? "No damage"
														: formatCurrency(sideStat.cost, rateCard.currency)}
											</span>
										</div>
									</button>
								);
							})}
						</div>
					</Box>

					<Box
						title='Inspection details'
						className='flex-1'
						bodyClassName='px-4 py-1'>
						<dl>
							<Row label='Report'>{activeInspection.reportNumber}</Row>
							<Row label='Survey'>{activeInspection.surveyDate}</Row>
							<Row label='Source'>{activeInspection.source}</Row>
							<Row label='Captured by'>{activeInspection.capturedBy}</Row>
							{activeInspection.reviewedBy && (
								<Row label={locked ? "Approved by" : "Flagged by"}>
									{activeInspection.reviewedBy}, {activeInspection.reviewedAt}
								</Row>
							)}
						</dl>
					</Box>
				</div>
			</div>

			<Box title='Recent scans' bodyClassName='p-3'>
				<ul className='grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3'>
					{inspections.slice(0, 5).map((item) => {
						const isSelected = item.id === activeInspection.id;
						const thumb = (["REAR", "LEFT", "RIGHT", "TOP"] as ContainerSide[])
							.map((s) => item.captures?.[s])
							.find(hasPhoto)?.imageUrl;
						const flagged =
							item.riskLevel === "HIGH" || item.riskLevel === "CRITICAL";
						return (
							<li key={item.id}>
								<button
									type='button'
									onClick={() => setActiveInspectionId(item.id)}
									aria-current={isSelected}
									className={`w-full flex items-center gap-3 p-2 rounded-md border-2 text-left btn-press transition ${
										isSelected
											? "border-harbor bg-harbor-50"
											: "border-line hover:border-line-strong"
									}`}>
									{thumb ? (
										<img
											src={thumb}
											alt=''
											className='w-14 h-10 rounded object-cover shrink-0'
										/>
									) : (
										<span className='w-14 h-10 rounded bg-stage flex items-center justify-center shrink-0'>
											<ImageOff
												className='w-4 h-4 text-white/50'
												aria-hidden='true'
											/>
										</span>
									)}
									<span className='flex-1 min-w-0'>
										<span
											className={`flex items-center gap-1.5 font-display font-bold ${isSelected ? "text-harbor" : "text-ink"}`}>
											<span className='truncate'>{scanName(item)}</span>
											{flagged && (
												<span
													className={`w-2 h-2 rounded-full shrink-0 ${item.riskLevel === "CRITICAL" ? "bg-stop" : "bg-signal"}`}
													aria-label={`${item.riskLevel} risk`}
												/>
											)}
										</span>
										<span className='block text-xs text-ink-3 truncate'>
											{item.stage}, {item.gateName}
										</span>
									</span>
								</button>
							</li>
						);
					})}
				</ul>
			</Box>
		</div>
	);
}
