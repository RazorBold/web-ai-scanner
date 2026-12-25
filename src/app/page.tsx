"use client";

import React, { useEffect, useId, useMemo, useState } from "react";
import Link from "next/link";
import {
	Check,
	ClipboardCheck,
	FileText,
	GitCompare,
	ImageOff,
	Maximize2,
	Minimize2,
	Pencil,
	ShieldAlert,
} from "lucide-react";
import { useScanner } from "@/context/ScannerContext";
import { ContainerViewport } from "@/components/ContainerViewport";
import { DamageBreakdown } from "@/components/DamageBreakdown";
import { classColor, groupByClass, inspectionGroups } from "@/lib/damage-class";
import {
	Box,
	ContainerMark,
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
	DefectItem,
	InspectionRecord,
	ViewMode,
} from "@/types/cdd";
import { checkIsComplete, sideProgress } from "@/lib/final-check";
import {
	formatCurrency,
	validateIso6346,
} from "@/lib/iso6346";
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
			className={`${vertical ? "h-40" : "h-14"} rounded-md overflow-hidden bg-ink border border-line flex items-center justify-center`}>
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
		activeInspection,
		setActiveInspectionId,
		activeSide,
		setActiveSide,
		activeViewMode,
		setActiveViewMode,
		rateCard,
		checkOf,
		updateInspectionOcr,
		getInspectionTotals,
		getSideTotals,
	} = useScanner();

	/* ================================================================ */
	/* 1. SEMUA HOOKS DI ATAS — urutan sama setiap render               */
	/* ================================================================ */

	const [editingOcr, setEditingOcr] = useState(false);
	const [ocrDraftId, setOcrDraftId] = useState("");
	const [ocrDraftIso, setOcrDraftIso] = useState("");
	const [ocrDraftPlate, setOcrDraftPlate] = useState("");
	const [cameraFull, setCameraFull] = useState(false);
	const [filterId, setFilterId] = useState("all");
	const [focusId, setFocusId] = useState<string | null>(null);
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

	const groups = useMemo(
		() => inspectionGroups(activeInspection, rateCard),
		[activeInspection, rateCard],
	);
	const filter = groups.find((g) => g.id === filterId);
	const filterTypes = filter?.types;
	const shownInspection = useMemo(() => {
		const types = filterTypes;
		if (!types || !activeInspection?.captures) return activeInspection;
		return {
			...activeInspection,
			captures: Object.fromEntries(
				Object.entries(activeInspection.captures).map(([s, c]) => [
					s,
					{
						...c,
						defects: c.defects.filter((d) => types.includes(d.type)),
						rustScan: types.includes("RUST") ? c.rustScan : undefined,
					},
				]),
			) as InspectionRecord["captures"],
		};
	}, [activeInspection, filterTypes]);

	const activeCapture: CameraCapture | undefined =
		shownInspection?.captures?.[activeSide];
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
			shownInspection
				? getInspectionTotals(shownInspection)
				: {
						totalAreaCm2: 0,
						totalCost: 0,
						totalDefects: 0,
						newDefectsCount: 0,
					},
		[shownInspection, getInspectionTotals],
	);

	const sealProblem =
		activeInspection?.sealStatus === "Tampered" ||
		activeInspection?.sealStatus === "Damaged" ||
		activeInspection?.sealStatus === "Missing";

	const ocrWasRead = (activeInspection?.ocrConfidence ?? 0) > 0;

	/* ================================================================ */
	/* 3. EARLY RETURN SETELAH SEMUA HOOKS                              */
	/* ================================================================ */

	if (!activeInspection || !activeInspection.captures) {
		return (
			<div className='p-6 text-ink-3'>
				<p className='text-lg font-medium'>No inspection data available.</p>
				<p className='text-sm mt-1'>
					{inspections.length === 0
						? "Loading from database…"
						: "Select an inspection from the list."}
				</p>
			</div>
		);
	}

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

	/** Shows a finding from the list on its photo. */
	const showOnPhoto = (d: DefectItem) => {
		setActiveSide(d.side);
		setActiveViewMode("markers");
		setFocusId(d.id);
		document
			.getElementById("camera")
			?.scrollIntoView({ behavior: "smooth", block: "start" });
	};

	const approved = activeInspection.status === "Approved";
	const check = checkOf(activeInspection.id);
	const toCheck = SIDES.reduce(
		(n, s) =>
			n +
			sideProgress(activeInspection, s, check, rateCard.measure).main.filter(
				(d) => !check.checked.includes(d.id),
			).length,
		0,
	);
	const checkLabel = checkIsComplete(activeInspection, check, rateCard.measure)
		? "Sign off"
		: `${check.checked.length || check.sides.length ? "Continue" : "Start"} final check${toCheck ? ` (${toCheck})` : ""}`;

	/* ================================================================ */
	/* 5. RENDER                                                        */
	/* ================================================================ */

	return (
		<div className='space-y-5'>
			{/* The container at the gate */}
			<section
				className={`${panel} px-5 py-4 flex flex-wrap items-center justify-between gap-x-8 gap-y-4`}>
				<div className='flex flex-wrap items-center gap-x-8 gap-y-3'>
					<div>
						<ContainerMark id={activeInspection.containerId} size='lg' />
						<div className='mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-2'>
							<span>
								<strong className='font-semibold text-ink'>
									{activeInspection.isoCode}
								</strong>{" "}
								{activeInspection.capacity}{" "}
								{activeInspection.containerType.toLowerCase()}
							</span>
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
						className={`${fieldInline} max-w-full sm:max-w-64`}>
						{inspections.map((insp) => (
							<option key={insp.id} value={insp.id}>
								{insp.containerId}, {insp.stage}
							</option>
						))}
					</select>
					<Link
						href={`/compare?id=${activeInspection.id}`}
						className={btn.secondary}>
						<GitCompare className='w-4 h-4' />
						Compare with entry
					</Link>
					<Link
						href={`/reports?id=${activeInspection.id}`}
						className={approved ? btn.primary : btn.secondary}>
						<FileText className='w-4 h-4' />
						Survey report
					</Link>
					{!approved && (
						<Link href='/review' className={btn.primary}>
							<ClipboardCheck className='w-4 h-4' />
							{checkLabel}
						</Link>
					)}
				</div>
			</section>

			<div className='grid grid-cols-1 xl:grid-cols-12 gap-5 [&>*]:min-w-0'>
				{/* LEFT — identity, condition, decision */}
				<div className='xl:col-span-3 flex flex-col gap-5'>
					<Box
						title='What the camera read'
						action={
							!editingOcr ? (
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
						{editingOcr ? (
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
											: "Check digit matches. Typed in by hand, not read by the camera."
										: `Check digit should be ${isoValidation.expectedCheckDigit ?? "?"}. Compare with the crop before approving.`}
								</p>
								<dl className='mt-2'>
									<Row label='Trailer'>
										<span className='font-display text-base font-bold'>
											{activeInspection.trailerPlate}
										</span>
									</Row>
									<Row label='Seal'>
										<span
											className={`inline-flex items-center gap-1.5 font-semibold ${sealProblem ? "text-stop" : ""}`}>
											{sealProblem && <ShieldAlert className='w-4 h-4' />}
											{activeInspection.sealStatus}
										</span>
									</Row>
									<Row label='Hazmat placard' strong>
										{activeInspection.hazmatStatus === "N/A"
											? "None"
											: activeInspection.hazmatStatus}
									</Row>
								</dl>
							</>
						)}
					</Box>

					<Box title='Damage and repair' className='flex-1'>
						<div role='group' aria-label='Show damage type' className='space-y-1.5'>
							{groups.map((g) => (
								<button
									key={g.id}
									type='button'
									aria-pressed={filter?.id === g.id}
									onClick={() => setFilterId(filter?.id === g.id ? "all" : g.id)}
									className={`w-full flex items-center gap-2.5 rounded-md border px-2.5 py-2 text-left text-sm transition-colors ${
										filter?.id === g.id
											? "border-harbor bg-harbor-50"
											: "border-line hover:border-line-strong"
									}`}>
									<span
										className='w-3 h-3 rounded-sm shrink-0'
										style={{ backgroundColor: classColor(g) }}
									/>
									<span className='flex-1 min-w-0'>
										<span className='block font-semibold text-ink'>{g.label}</span>
										<span className='block text-xs text-ink-2'>
											{g.defects.length === 0
												? g.detected
													? g.id === "rust" &&
														SIDES.some((s) => activeInspection.captures[s]?.rustScan)
														? "No panel over the limit"
														: "None recorded"
													: "None marked, AI not ready"
												: `${g.defects.length} found, ${g.fresh} new`}
										</span>
									</span>
									<span className='text-right tabular-nums'>
										<span className='block font-semibold text-ink'>
											{formatCurrency(g.charged, rateCard.currency)}
										</span>
										<span className='block text-xs text-ink-3'>to charge</span>
									</span>
								</button>
							))}
						</div>
						<dl className='mt-3'>
							<Row label={filter ? `${filter.label}, all sides` : "Findings, all sides"} strong>
								{totals.totalDefects}
							</Row>
							<Row label='Repair estimate' strong>
								{formatCurrency(totals.totalCost, rateCard.currency)}
							</Row>
						</dl>
						<div className='mt-3 rounded-md bg-harbor-50 px-3 py-2.5'>
							<div className='text-sm text-harbor-700'>
								{filter ? `${filter.label}, to charge` : "Total to charge"}
							</div>
							<div className='font-display text-[1.75rem] leading-tight font-semibold text-harbor'>
								{formatCurrency(
									(filter ? [filter] : groups).reduce((sum, g) => sum + g.charged, 0),
									rateCard.currency,
								)}
							</div>
							<div className='text-xs text-ink-2'>
								New damage that needs repair.
							</div>
						</div>
					</Box>
				</div>

				{/* CENTER — the selected camera */}
				<Box
					id='camera'
					className={
						cameraFull
							? "fixed inset-0 z-50 !rounded-none flex flex-col"
							: "xl:col-span-6 flex flex-col"
					}
					bodyClassName={`p-4 flex-1 flex flex-col ${cameraFull ? "overflow-y-auto" : ""}`}
					title={`${SIDE_LABEL[activeSide]} camera`}
					action={
						<>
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
											activeViewMode === "quad"
												? "calc((100vh - 13rem) * 1.78)"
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
										className={`flex-1 px-3 h-8 rounded text-sm transition-colors ${active ? "bg-paper text-harbor font-semibold shadow-[0_1px_2px_rgba(14,34,64,0.12)]" : "text-ink-2 hover:text-ink"}`}>
										{m.label}
									</button>
								);
							})}
						</div>

						{activeHasPhoto && activeCapture ? (
							<ContainerViewport
								capture={activeCapture}
								containerId={activeInspection.containerId}
								isoCode={activeInspection.isoCode}
								trailerPlate={activeInspection.trailerPlate}
								viewMode={activeViewMode}
								rateCard={rateCard}
								expanded={cameraFull}
								focusId={focusId}
							/>
						) : (
							<div className='rounded-md bg-ink aspect-[4/3] flex items-center justify-center'>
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

					</div>
				</Box>

				{/* RIGHT — other angles, record details, queue */}
				<div className='xl:col-span-3 flex flex-col gap-5'>
					<Box title='Portal cameras' bodyClassName='p-3'>
						<div className='grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 gap-2.5'>
							{SIDES.map((side) => {
								const cap = shownInspection.captures[side];
								const sideStat = getSideTotals(shownInspection, side);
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
										className={`w-full text-left rounded-md overflow-hidden bg-paper border-2 transition-colors ${
											isSelected
												? "border-harbor"
												: "border-line hover:border-line-strong"
										}`}>
										<div className='relative aspect-[4/3] bg-ink'>
											{photoReady ? (
												<img
													src={cap.imageUrl}
													alt={`${SIDE_LABEL[side]} camera`}
													className={`absolute inset-0 w-full h-full ${cap.width && cap.height && cap.width / cap.height > 2 ? "object-contain" : "object-cover"}`}
												/>
											) : (
												<NoPhoto className='absolute inset-0' />
											)}
											{sideStat.count > 0 && (
												<span
													className={`absolute top-1.5 right-1.5 h-5 min-w-5 px-1 rounded text-xs font-bold flex items-center justify-center ${
														hasNew
															? "bg-signal text-white"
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
														? filter
															? "None found"
															: "No damage"
														: `${formatCurrency(sideStat.cost, rateCard.currency)} estimate`}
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
							<Row label='Manager'>{activeInspection.manager}</Row>
						</dl>
					</Box>
				</div>
			</div>

			<Box
				title='Damage report'
				bodyClassName='p-4 lg:p-5'
				action={
					filter && (
						<button
							type='button'
							onClick={() => setFilterId("all")}
							className={btn.ghost}>
							Show all damage
						</button>
					)
				}>
				<DamageBreakdown
					inspection={activeInspection}
					rateCard={rateCard}
					only={filter?.id}
					selectedId={focusId}
					onSelect={showOnPhoto}
				/>
			</Box>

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
									className={`w-full flex items-center gap-3 p-2 rounded-md border-2 text-left transition-colors ${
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
										<span className='w-14 h-10 rounded bg-ink flex items-center justify-center shrink-0'>
											<ImageOff
												className='w-4 h-4 text-white/50'
												aria-hidden='true'
											/>
										</span>
									)}
									<span className='flex-1 min-w-0'>
										<span
											className={`flex items-center gap-1.5 font-display font-bold ${isSelected ? "text-harbor" : "text-ink"}`}>
											<span className='truncate'>{item.containerId}</span>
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
