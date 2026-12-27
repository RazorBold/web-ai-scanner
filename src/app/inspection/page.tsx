"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, FileText, GitCompare, ImageOff, ListChecks, Maximize2, MessageSquare, Minimize2 } from "lucide-react";
import { useScanner } from "@/context/ScannerContext";
import { useSession } from "@/lib/auth";
import { ConditionSummary } from "@/components/Condition";
import { ContainerViewport } from "@/components/ContainerViewport";
import { CountUp } from "@/components/CountUp";
import { DamageBreakdown } from "@/components/DamageBreakdown";
import { DamageClasses } from "@/components/inspection/DamageClasses";
import { InspectionInfo } from "@/components/inspection/InspectionInfo";
import { InspectionDetails, PortalCameras, VIEWS } from "@/components/inspection/PortalCameras";
import { Box, ContainerMark, NoScans, RiskChip, Stat, StatusTag, Tabs, btn, fieldInline, panel } from "@/components/ui";
import { DAMAGE_CLASSES, classColor, inspectionGroups } from "@/lib/damage-class";
import { SIDES } from "@/lib/damage-review";
import { checkIsComplete, sideProgress } from "@/lib/final-check";
import { describeIso, formatCurrency } from "@/lib/iso6346";
import { canCorrect, findPreviousScan, scanName } from "@/lib/pairing";
import type { DefectItem, InspectionRecord, ViewMode } from "@/types/cdd";

const VIEW_MODES: { id: ViewMode; label: string }[] = [
	{ id: "markers", label: "Damage" },
	{ id: "raw", label: "Photo" },
	{ id: "heatmap", label: "Heat map" },
	{ id: "cost", label: "Repair cost" },
	{ id: "quad", label: "All four" },
];

const COLOURS = DAMAGE_CLASSES.map((c) => [classColor(c), c.label]);
const BAR_COLOURS = [
	["#00c800", "Straight (LURUS)"],
	["#ffc800", "Check manually (CEK MANUAL)"],
	["#ff0000", "Bent (BENGKOK)"],
];

function Legend({ title, items, bars = false }: { title: string; items: string[][]; bars?: boolean }) {
	return (
		<div className='flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-2'>
			<span className='font-medium text-ink'>{title}</span>
			{items.map(([color, label]) => (
				<span key={label} className='inline-flex items-center gap-1.5'>
					<span className={bars ? "h-3.5 w-1 rounded-sm" : "h-2.5 w-2.5 rounded-sm"} style={{ backgroundColor: color }} />
					{label}
				</span>
			))}
		</div>
	);
}

/** Where the findings are checked one by one. A supervisor also approves the scan there. */
function FinalCheckLink({ scan }: { scan: InspectionRecord }) {
	const { checkOf, rateCardOf } = useScanner();
	const { measure } = rateCardOf(scan);
	const supervisor = useSession()?.supervisor;
	const check = checkOf(scan.id);
	const left = SIDES.reduce((n, s) => n + sideProgress(scan, s, check, measure).main.filter((d) => !check.checked.includes(d.id)).length, 0);
	const label = checkIsComplete(scan, check, measure)
		? supervisor ? "Sign off" : "Final check done"
		: `${check.checked.length || check.sides.length ? "Continue" : "Start"} final check${left ? ` (${left})` : ""}`;
	return (
		<Link href='/review' className={btn.primary}>
			<ListChecks className='w-4 h-4' />
			{label}
		</Link>
	);
}

/** The container, the money, and the next step, always in the first glance. */
function DecisionBar({ scan, locked }: { scan: InspectionRecord; locked: boolean }) {
	const { getInspectionTotals, rateCardOf, updateInspectionStatus } = useScanner();
	const session = useSession();
	const { currency } = rateCardOf(scan);
	const totals = getInspectionTotals(scan);
	return (
		<section aria-label='Summary and decision' className={`${panel} flex flex-wrap items-center gap-x-8 gap-y-3 px-4 py-3`}>
			<div>
				<ContainerMark id={scan.containerId} size='lg' />
				<p className='mt-1.5 text-sm text-ink-2'>{[describeIso(scan), scan.stage, scan.gateName].filter(Boolean).join(", ")}</p>
			</div>
			<div className='flex flex-col items-start gap-1.5'>
				<RiskChip risk={scan.riskLevel} />
				<StatusTag status={scan.status} />
			</div>
			<div className='flex flex-wrap gap-x-8 gap-y-2 xl:ml-auto'>
				<Stat label='Findings'>
					{totals.totalDefects}
					{totals.newDefectsCount > 0 && <span className='ml-1.5 text-base text-signal-700'>{totals.newDefectsCount} new</span>}
				</Stat>
				<Stat label='Damaged area'>
					{totals.totalAreaCm2.toLocaleString("en-US", { maximumFractionDigits: 0 })}
					<span className='ml-1 text-base text-ink-2'>cm²</span>
				</Stat>
				<Stat label='Repair estimate'>
					<CountUp value={totals.totalCost} format={(n) => formatCurrency(n, currency)} />
				</Stat>
			</div>
			<div className='flex max-w-72 flex-col gap-2'>
				{!locked && canCorrect(scan, session) && (
					<div className='flex flex-wrap gap-2'>
						{session?.supervisor && (
							<button
								type='button'
								onClick={() => updateInspectionStatus(scan.id, "Flagged")}
								disabled={scan.status === "Flagged"}
								className={btn.secondary}>
								<AlertTriangle className='w-4 h-4' />
								{scan.status === "Flagged" ? "Flagged" : "Flag"}
							</button>
						)}
						<FinalCheckLink scan={scan} />
					</div>
				)}
				{(locked || !session?.supervisor) && (
					<p className='text-sm text-ink-2'>
						{scan.status === "To Be Reviewed"
							? "Waiting for a supervisor to approve or flag this scan."
							: `${scan.status}${scan.reviewedBy ? ` by ${scan.reviewedBy}` : ""}.`}
					</p>
				)}
			</div>
		</section>
	);
}

/** Centre: the selected photo, as large as the screen allows. */
function InspectionViewer({ scan, focusId }: { scan: InspectionRecord; /** Finding picked in the damage report. */ focusId: string | null }) {
	const { activeSide, setActiveSide, activeViewMode, setActiveViewMode, rateCardOf } = useScanner();
	const rateCard = rateCardOf(scan);
	const capture = scan.captures[activeSide];
	const photo = Boolean(capture?.imageUrl);
	const quad = activeViewMode === "quad";
	const ratio = capture?.width && capture?.height ? capture.width / capture.height : 16 / 9;

	const [full, setFull] = useState(false);
	useEffect(() => {
		if (!full) return;
		// Pertanyaan yang terbuka di atasnya memakai Escape lebih dulu
		const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector("dialog[open]") && setFull(false);
		window.addEventListener("keydown", onKey);
		const before = document.body.style.overflow;
		document.body.style.overflow = "hidden";
		return () => {
			window.removeEventListener("keydown", onKey);
			document.body.style.overflow = before;
		};
	}, [full]);

	const label = VIEWS.find((v) => v.side === activeSide)!.label;

	return (
		<Box
			id='camera'
			className={full ? "panel-full fixed inset-0 z-50 !rounded-none flex flex-col" : "flex flex-col"}
			bodyClassName={`p-3 flex-1 flex flex-col ${full ? "overflow-y-auto" : ""}`}
			title={
				<Tabs
					label='Camera'
					value={activeSide}
					onChange={setActiveSide}
					items={VIEWS.map((v) => ({ id: v.side, label: v.label, count: scan.captures[v.side]?.defects.length }))}
				/>
			}
			action={
				<button type='button' onClick={() => setFull((v) => !v)} aria-pressed={full} className={btn.secondary}>
					{full ? <Minimize2 className='w-4 h-4' /> : <Maximize2 className='w-4 h-4' />}
					<span className='sr-only 2xl:not-sr-only'>{full ? "Exit full screen" : "Full screen"}</span>
				</button>
			}>
			<div
				className='flex-1 flex flex-col w-full mx-auto'
				style={full ? { maxWidth: quad ? (ratio > 2.5 ? undefined : "calc((100vh - 13rem) * 1.78)") : `calc((100vh - 14rem) * ${Math.max(ratio, 16 / 9)})` } : undefined}>
				<div className='mb-3'>
					<Tabs label='View' value={activeViewMode} onChange={setActiveViewMode} items={VIEW_MODES} />
				</div>

				{photo ? (
					<ContainerViewport
						capture={capture}
						containerId={scan.containerId}
						isoCode={scan.isoCode}
						trailerPlate={scan.trailerPlate}
						viewMode={activeViewMode}
						rateCard={rateCard}
						expanded={full}
						focusId={focusId}
					/>
				) : (
					<div className='aspect-video rounded-md bg-stage flex flex-col items-center justify-center px-6 text-center'>
						<ImageOff className='w-8 h-8 text-white/50' aria-hidden='true' />
						<p className='mt-3 font-semibold text-white'>No {label.toLowerCase()} photo in this scan</p>
						<p className='mt-1 text-sm text-white/60'>This side was not photographed, so nothing can be said about its condition.</p>
					</div>
				)}

				<div className='mt-auto space-y-1.5 pt-3'>
					<Legend title='Damage' items={COLOURS} />
					{activeSide === "REAR" && photo && !quad && (
						<>
							<Legend title='Locking bars' items={BAR_COLOURS} bars />
							<p className='text-xs text-ink-3'>Bars are lines on the photo and are not counted as findings. A bar without a line was not checked.</p>
						</>
					)}
				</div>
			</div>
		</Box>
	);
}

function RecentScans({ activeId }: { activeId: string }) {
	const { inspections, setActiveInspectionId } = useScanner();
	return (
		<Box title='Recent scans' bodyClassName='p-3'>
			<ul className='grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-2.5'>
				{inspections.slice(0, 5).map((item) => {
					const selected = item.id === activeId;
					const thumb = [...SIDES].reverse().map((s) => item.captures[s]?.imageUrl).find(Boolean);
					const risky = item.riskLevel === "HIGH" || item.riskLevel === "CRITICAL";
					return (
						<li key={item.id}>
							<button
								type='button'
								onClick={() => setActiveInspectionId(item.id)}
								aria-current={selected}
								className={`w-full flex items-center gap-3 p-2 rounded-md border-2 text-left transition-colors ${selected ? "border-brand bg-harbor-50" : "border-line hover:border-line-strong"}`}>
								<span className='flex h-10 w-14 shrink-0 items-center justify-center overflow-hidden rounded bg-stage'>
									{thumb ? (
										// eslint-disable-next-line @next/next/no-img-element
										<img src={thumb} alt='' loading='lazy' decoding='async' className='h-full w-full object-cover' />
									) : (
										<ImageOff className='w-4 h-4 text-white/50' aria-hidden='true' />
									)}
								</span>
								<span className='min-w-0 flex-1'>
									<span className='flex items-center gap-1.5 font-display font-bold'>
										<span className='truncate'>{scanName(item)}</span>
										{risky && <span className='h-2 w-2 shrink-0 rounded-full bg-stop' role='img' aria-label={`${item.riskLevel.toLowerCase()} risk`} />}
									</span>
									<span className='block truncate text-xs text-ink-3'>{item.stage}, {item.surveyDate}</span>
								</span>
							</button>
						</li>
					);
				})}
			</ul>
		</Box>
	);
}

export default function GateInspectionPage() {
	const { inspections, loadState, activeInspection: scan, setActiveInspectionId, activeViewMode, setActiveViewMode, setActiveSide, rateCardOf } = useScanner();
	const rateCard = rateCardOf(scan);
	const [pickedId, setPickedId] = useState<string | null>(null);
	const [focusId, setFocusId] = useState<string | null>(null);
	const groups = useMemo(() => inspectionGroups(scan, rateCard), [scan, rateCard]);
	const picked = groups.find((g) => g.id === pickedId);
	// Satu jenis dipilih: foto dan daftar sisinya hanya menampilkan jenis itu
	const shown = useMemo<InspectionRecord>(() => {
		const types = picked?.types;
		if (!types) return scan;
		return {
			...scan,
			captures: Object.fromEntries(
				Object.entries(scan.captures).map(([side, c]) => [
					side,
					{ ...c, defects: c.defects.filter((d) => types.includes(d.type)), rustScan: types.includes("RUST") ? c.rustScan : undefined },
				]),
			) as InspectionRecord["captures"],
		};
	}, [scan, picked]);
	if (inspections.length === 0) return <NoScans state={loadState} />;

	// Setelah Approve, scan jadi bukti dan database menolak perubahan
	const locked = scan.status === "Approved";
	const previous = findPreviousScan(scan, inspections);
	// All four memakai seluruh lebar tengah dan kiri supaya keempat gambarnya besar
	const quad = activeViewMode === "quad";

	/** Shows a finding from the damage report on its photo. */
	const showOnPhoto = (d: DefectItem) => {
		setActiveSide(d.side);
		setActiveViewMode("markers");
		setFocusId(d.id);
		document.getElementById("camera")?.scrollIntoView({ behavior: "smooth", block: "start" });
	};

	return (
		<div className='space-y-4'>
			<div className='flex flex-wrap items-center gap-2'>
				<h1 className='mr-2 font-display text-2xl font-semibold'>Gate inspection</h1>
				<label className='sr-only' htmlFor='insp-select'>Switch inspection</label>
				<select id='insp-select' value={scan.id} onChange={(e) => setActiveInspectionId(e.target.value)} className={`${fieldInline} w-full sm:w-72`}>
					{inspections.map((i) => (
						<option key={i.id} value={i.id}>
							{scanName(i)}, {i.stage}, {i.status === "To Be Reviewed" ? "Needs review" : i.status}, {i.surveyDate}
						</option>
					))}
				</select>
				<div className='flex flex-wrap gap-2 md:ml-auto'>
					<Link href={`/compare?id=${scan.id}`} className={btn.secondary}>
						<GitCompare className='w-4 h-4' />
						Compare
					</Link>
					<Link href={`/messages?${scan.automatic ? "" : `to=${scan.capturedById}&`}scan=${scan.id}`} className={btn.secondary}>
						<MessageSquare className='w-4 h-4' />
						Message
					</Link>
					<Link href={`/reports?id=${scan.id}`} className={btn.secondary}>
						<FileText className='w-4 h-4' />
						Survey report
					</Link>
				</div>
			</div>

			<DecisionBar scan={scan} locked={locked} />
			{previous && <ConditionSummary before={previous} after={scan} />}

			<div
				className={`grid grid-cols-1 items-start gap-4 [&>*]:min-w-0 ${quad ? "xl:grid-cols-[minmax(0,1fr)_17rem] 2xl:grid-cols-[minmax(0,1fr)_20rem]" : "lg:grid-cols-[17rem_minmax(0,1fr)] xl:grid-cols-[17rem_minmax(0,1fr)_17rem] 2xl:grid-cols-[20rem_minmax(0,1fr)_20rem]"}`}>
				<div className={quad ? "order-last grid items-start gap-4 lg:grid-cols-2 xl:col-span-2" : "order-2 space-y-4 lg:order-none"}>
					<InspectionInfo key={scan.id} scan={scan} locked={locked} />
					<DamageClasses scan={scan} groups={groups} picked={picked} onPick={setPickedId} currency={rateCard.currency} />
				</div>
				<InspectionViewer scan={shown} focusId={focusId} />
				<div className={`space-y-4 ${quad ? "" : "order-3 lg:col-span-2 xl:col-span-1"}`}>
					<PortalCameras scan={shown} />
					<InspectionDetails scan={scan} />
				</div>
			</div>

			<Box
				title='Damage report'
				bodyClassName='p-4 lg:p-5'
				action={picked && <button type='button' onClick={() => setPickedId(null)} className={btn.ghost}>Show all damage</button>}>
				<DamageBreakdown inspection={scan} rateCard={rateCard} only={picked?.id} selectedId={focusId} onSelect={showOnPhoto} />
			</Box>

			<RecentScans activeId={scan.id} />
		</div>
	);
}
