"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, FileText, GitCompare, ImageOff, Maximize2, MessageSquare, Minimize2, Plus, Trash2 } from "lucide-react";
import { useScanner } from "@/context/ScannerContext";
import { useSession } from "@/lib/auth";
import { ConditionSummary } from "@/components/Condition";
import { ContainerViewport } from "@/components/ContainerViewport";
import { CountUp } from "@/components/CountUp";
import { InspectionInfo } from "@/components/inspection/InspectionInfo";
import { MarkerForm, type MarkerBox, type MarkerDetails } from "@/components/inspection/MarkerForm";
import { InspectionDetails, PortalCameras, VIEWS } from "@/components/inspection/PortalCameras";
import { Box, ContainerMark, DataRow, NoScans, RiskChip, Stat, StatusTag, Tabs, btn, fieldInline, panel } from "@/components/ui";
import { HEAT_INTENSITY, SIDES, allDefects, defectLabel } from "@/lib/damage-review";
import { describeIso, formatCurrency } from "@/lib/iso6346";
import { findPreviousScan, scanName } from "@/lib/pairing";
import type { DefectType, InspectionRecord, ViewMode } from "@/types/cdd";

const VIEW_MODES: { id: ViewMode; label: string }[] = [
	{ id: "markers", label: "Damage" },
	{ id: "raw", label: "Photo" },
	{ id: "heatmap", label: "Heat map" },
	{ id: "cost", label: "Repair cost" },
	{ id: "quad", label: "All four" },
];

const COLOURS = [
	["#e0301e", "Hole, seal, major"],
	["#f26a1b", "Dent, crack, bend"],
	["#14b8d4", "Rust"],
	["#facc15", "Scratch, stain"],
];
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

/** The container, the money, and the decision, always in the first glance. */
function DecisionBar({ scan, locked }: { scan: InspectionRecord; locked: boolean }) {
	const { getInspectionTotals, rateCardOf, updateInspectionStatus } = useScanner();
	const supervisor = useSession()?.supervisor;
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
			{supervisor ? (
				<div className='flex gap-2'>
					<button
						type='button'
						onClick={() => updateInspectionStatus(scan.id, "Flagged")}
						disabled={locked || scan.status === "Flagged"}
						className={btn.secondary}>
						<AlertTriangle className='w-4 h-4' />
						{scan.status === "Flagged" ? "Flagged" : "Flag"}
					</button>
					<button type='button' onClick={() => updateInspectionStatus(scan.id, "Approved")} disabled={locked} className={btn.primary}>
						<Check className='w-4 h-4' />
						{locked ? "Approved" : "Approve"}
					</button>
				</div>
			) : (
				<p className='max-w-52 text-sm text-ink-2'>
					{scan.status === "To Be Reviewed"
						? "Waiting for a supervisor to approve or flag this scan."
						: `${scan.status}${scan.reviewedBy ? ` by ${scan.reviewedBy}` : ""}.`}
				</p>
			)}
		</section>
	);
}

/** Centre: the selected photo, as large as the screen allows. */
function InspectionViewer({ scan, locked }: { scan: InspectionRecord; locked: boolean }) {
	const { activeSide, setActiveSide, activeViewMode, setActiveViewMode, rateCardOf, addDefect, updateDefect, deleteDefect, saving } = useScanner();
	const rateCard = rateCardOf(scan);
	const capture = scan.captures[activeSide];
	const photo = Boolean(capture?.imageUrl);
	const quad = activeViewMode === "quad";
	const ratio = capture?.width && capture?.height ? capture.width / capture.height : 16 / 9;

	const [full, setFull] = useState(false);
	const [editMode, setEditMode] = useState(false);
	// Dicatat bersama scan dan sisinya, supaya kotak tidak terbawa ke foto lain
	const here = `${scan.id}:${activeSide}`;
	const [drawWhere, setDrawWhere] = useState<string | null>(null);
	const [draft, setDraft] = useState<{ where: string; box: MarkerBox } | null>(null);
	const [type, setType] = useState<DefectType>("DENT");

	const editing = editMode && !locked && activeViewMode === "markers" && photo;
	const drawing = editing && drawWhere === here;
	const box = editing && draft?.where === here ? draft.box : null;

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

	const startDrawing = () => {
		setDraft(null);
		setDrawWhere(here);
	};
	const cancel = () => {
		setDraft(null);
		setDrawWhere(null);
	};

	const saveMarker = async (details: MarkerDetails) => {
		if (!box) return;
		const markerNumber = Math.max(0, ...allDefects(scan).map((d) => d.markerNumber)) + 1;
		const cx = box.x + box.w / 2;
		const saved = await addDefect(scan.id, activeSide, {
			...details,
			id: `manual-${scan.id}-${markerNumber}`,
			markerNumber,
			label: defectLabel(details.type, details.severity),
			side: activeSide,
			panelSection: Math.min(6, Math.max(1, Math.ceil(cx / (100 / 6)))),
			confidence: 1,
			age: details.isNewDamage ? "NEW" : "EXISTING",
			bbox: box,
			hotspot: {
				cx,
				cy: box.y + box.h / 2,
				r: Math.min(12, Math.max(2.5, Math.max(box.w, box.h) * 0.9)),
				intensity: HEAT_INTENSITY[details.severity],
			},
		});
		// Kalau gagal, kotaknya tetap ada supaya bisa dicoba lagi
		if (saved) cancel();
	};

	const label = VIEWS.find((v) => v.side === activeSide)!.label;

	return (
		<Box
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
				<div className='mb-3 flex flex-wrap items-center justify-between gap-2'>
					<Tabs label='View' value={activeViewMode} onChange={setActiveViewMode} items={VIEW_MODES} />
					{activeViewMode === "markers" && photo && !locked && (
						<div className='flex items-center gap-2'>
							{editing && !drawing && !box && (
								<button type='button' onClick={startDrawing} className={btn.ghost}>
									<Plus className='w-4 h-4' />
									Add marker
								</button>
							)}
							<label className='inline-flex items-center gap-2 text-sm text-ink-2 cursor-pointer whitespace-nowrap'>
								<input type='checkbox' checked={editMode} onChange={(e) => setEditMode(e.target.checked)} className='w-4 h-4 accent-harbor' />
								Edit markers
							</label>
						</div>
					)}
				</div>

				{drawing && (
					<div className='mb-3 flex flex-wrap items-center gap-3 rounded-md border border-harbor/50 bg-harbor-50 px-3 py-2 text-sm'>
						<fieldset className='inline-flex rounded-md border border-line-strong bg-paper p-0.5'>
							<legend className='sr-only'>Marker shape</legend>
							<span className='rounded bg-brand px-2.5 py-1 text-xs font-semibold text-white'>Box</span>
							<button type='button' disabled className='px-2.5 py-1 text-xs text-ink-3' title='Needs a damage model that sends outlines. The current one sends boxes.'>
								Polygon, not available yet
							</button>
						</fieldset>
						<span className='mr-auto'>Drag on the photo to draw a box around the damage.</span>
						<button type='button' onClick={cancel} className={btn.ghost}>Cancel</button>
					</div>
				)}
				{box && (
					<MarkerForm
						box={box}
						capture={capture}
						isoCode={scan.isoCode}
						rateCard={rateCard}
						type={type}
						onType={setType}
						saving={saving}
						onRedraw={startDrawing}
						onCancel={cancel}
						onSave={saveMarker}
					/>
				)}

				{photo ? (
					<ContainerViewport
						capture={capture}
						containerId={scan.containerId}
						isoCode={scan.isoCode}
						trailerPlate={scan.trailerPlate}
						viewMode={activeViewMode}
						rateCard={rateCard}
						editable={editing}
						onDeleteDefect={(id) => deleteDefect(scan.id, activeSide, id)}
						onUpdateDefect={(id, patch) => updateDefect(scan.id, activeSide, id, patch)}
						expanded={full}
						drawing={drawing}
						onDrawn={(drawn) => {
							setDraft({ where: here, box: drawn });
							setDrawWhere(null);
						}}
						draft={box}
					/>
				) : (
					<div className='aspect-video rounded-md bg-stage flex flex-col items-center justify-center px-6 text-center'>
						<ImageOff className='w-8 h-8 text-white/50' aria-hidden='true' />
						<p className='mt-3 font-semibold text-white'>No {label.toLowerCase()} photo in this scan</p>
						<p className='mt-1 text-sm text-white/60'>This side was not photographed, so nothing can be said about its condition.</p>
					</div>
				)}

				<div className='mt-auto space-y-1.5 pt-3'>
					<Legend title='Markers' items={COLOURS} />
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

const NONE = <span className='text-ink-3'>-</span>;

/** The same page without a scan, so everyone can see where each result will show up. */
function EmptyInspection({ hasScans }: { hasScans: boolean }) {
	const { activeSide, setActiveSide, rateCard } = useScanner();
	const supervisor = useSession()?.supervisor;
	const rows = (labels: string[]) => <dl>{labels.map((label) => <DataRow key={label} label={label}>{NONE}</DataRow>)}</dl>;
	return (
		<>
			<section aria-label='Summary and decision' className={`${panel} flex flex-wrap items-center gap-x-8 gap-y-3 px-4 py-3`}>
				<div>
					<p className='font-display text-2xl font-semibold text-ink-3'>No container</p>
					<p className='mt-1 text-sm text-ink-2'>{hasScans ? "Choose a saved scan above." : "Nothing has been scanned yet."}</p>
				</div>
				<div className='flex flex-wrap gap-x-8 gap-y-2 xl:ml-auto'>
					<Stat label='Findings'>0</Stat>
					<Stat label='Damaged area'>0<span className='ml-1 text-base text-ink-2'>cm²</span></Stat>
					<Stat label='Repair estimate'>{formatCurrency(0, rateCard.currency)}</Stat>
				</div>
				{supervisor && (
					<div className='flex gap-2'>
						<button type='button' disabled className={btn.secondary}><AlertTriangle className='w-4 h-4' />Flag</button>
						<button type='button' disabled className={btn.primary}><Check className='w-4 h-4' />Approve</button>
					</div>
				)}
			</section>

			<div className='grid grid-cols-1 items-start gap-4 [&>*]:min-w-0 lg:grid-cols-[17rem_minmax(0,1fr)] xl:grid-cols-[17rem_minmax(0,1fr)_17rem] 2xl:grid-cols-[20rem_minmax(0,1fr)_20rem]'>
				<Box title='Container' className='order-2 lg:order-none'>
					<div className='grid grid-cols-[1fr_4rem] gap-2' aria-hidden='true'>
						<div className='h-12 rounded-md border border-line bg-stage' />
						<div className='h-12 rounded-md border border-line bg-stage' />
					</div>
					<div className='mt-2'>
						{rows(["Check digit", "OCR confidence", "ISO code", "Type", "Status", "Trailer plate", "Seal", "Hazmat placard", "Locking bars"])}
					</div>
				</Box>
				<Box
					bodyClassName='p-3'
					title={<Tabs label='Camera' value={activeSide} onChange={setActiveSide} items={VIEWS.map((v) => ({ id: v.side, label: v.label }))} />}>
					<div className='aspect-video rounded-md bg-stage flex flex-col items-center justify-center px-6 text-center'>
						<ImageOff className='w-8 h-8 text-white/50' aria-hidden='true' />
						<p className='mt-3 font-semibold text-white'>No {VIEWS.find((v) => v.side === activeSide)!.label.toLowerCase()} photo yet</p>
					</div>
					<div className='space-y-1.5 pt-3'>
						<Legend title='Markers' items={COLOURS} />
						{activeSide === "REAR" && <Legend title='Locking bars' items={BAR_COLOURS} bars />}
					</div>
				</Box>
				<div className='space-y-4 order-3 lg:col-span-2 xl:col-span-1'>
					<Box title='Portal cameras' bodyClassName='p-3'>
						<div className='grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 gap-2.5'>
							{VIEWS.map(({ side, label }) => (
								<button
									key={side}
									type='button'
									onClick={() => setActiveSide(side)}
									aria-pressed={activeSide === side}
									className={`text-left rounded-md overflow-hidden border-2 transition-colors ${activeSide === side ? "border-brand bg-harbor-50" : "border-line hover:border-line-strong"}`}>
									<span className='flex aspect-[4/3] items-center justify-center bg-stage'>
										<ImageOff className='w-5 h-5 text-white/50' aria-hidden='true' />
									</span>
									<span className='block px-2 py-1.5 leading-tight'>
										<span className='block text-sm font-semibold text-ink'>{label}</span>
										<span className='mt-0.5 block text-xs text-ink-3'>No photo</span>
									</span>
								</button>
							))}
						</div>
					</Box>
					<Box title='Inspection details' bodyClassName='px-4 py-1'>
						{rows(["Report ID", "Survey date", "Source", "Captured by", "Manager", "Status"])}
					</Box>
				</div>
			</div>
		</>
	);
}

export default function GateInspectionPage() {
	const { inspections, loadState, activeInspection: scan, setActiveInspectionId, activeViewMode, deleteInspection } = useScanner();
	const roles = useSession()?.roles;
	if (inspections.length === 0 && loadState !== "ready") return <NoScans state={loadState} />;

	const picker = (
		<>
			<h1 className='mr-2 font-display text-2xl font-semibold'>Gate inspection</h1>
			<label className='sr-only' htmlFor='insp-select'>Switch inspection</label>
			<select id='insp-select' value={scan?.id ?? ""} onChange={(e) => setActiveInspectionId(e.target.value)} className={`${fieldInline} w-full sm:w-72`}>
				<option value=''>{scan ? "Close this scan" : inspections.length === 0 ? "No scans yet" : "Choose a saved scan"}</option>
				{inspections.map((i) => (
					<option key={i.id} value={i.id}>
						{scanName(i)}, {i.stage}, {i.status === "To Be Reviewed" ? "Needs review" : i.status}, {i.surveyDate}
					</option>
				))}
			</select>
		</>
	);

	// Tetap kosong sampai ada scan yang dimasukkan atau dipilih
	if (!scan) {
		return (
			<div className='space-y-4'>
				<div className='flex flex-wrap items-center gap-2'>{picker}</div>
				<EmptyInspection hasScans={inspections.length > 0} />
			</div>
		);
	}

	// Setelah Approve, scan jadi bukti dan database menolak perubahan
	const locked = scan.status === "Approved";
	const previous = findPreviousScan(scan, inspections);
	// All four memakai seluruh lebar tengah dan kiri supaya keempat gambarnya besar
	const quad = activeViewMode === "quad";

	return (
		<div className='space-y-4'>
			<div className='flex flex-wrap items-center gap-2'>
				{picker}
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
					{roles?.includes("Admin") && (
						<button type='button' onClick={() => deleteInspection(scan.id)} className={btn.secondary}>
							<Trash2 className='w-4 h-4' />
							Delete
						</button>
					)}
				</div>
			</div>

			<DecisionBar scan={scan} locked={locked} />
			{previous && <ConditionSummary before={previous} after={scan} />}

			<div
				className={`grid grid-cols-1 items-start gap-4 [&>*]:min-w-0 ${quad ? "xl:grid-cols-[minmax(0,1fr)_17rem] 2xl:grid-cols-[minmax(0,1fr)_20rem]" : "lg:grid-cols-[17rem_minmax(0,1fr)] xl:grid-cols-[17rem_minmax(0,1fr)_17rem] 2xl:grid-cols-[20rem_minmax(0,1fr)_20rem]"}`}>
				<InspectionInfo key={scan.id} scan={scan} locked={locked} className={quad ? "order-last xl:col-span-2" : "order-2 lg:order-none"} />
				<InspectionViewer scan={scan} locked={locked} />
				<div className={`space-y-4 ${quad ? "" : "order-3 lg:col-span-2 xl:col-span-1"}`}>
					<PortalCameras scan={scan} />
					<InspectionDetails scan={scan} />
				</div>
			</div>

			<RecentScans activeId={scan.id} />
		</div>
	);
}
