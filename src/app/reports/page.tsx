"use client";

import React, { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { TelkomLogo } from "@/components/Theme";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, GitCompare, ListChecks, Printer } from "lucide-react";
import { useScanner } from "@/context/ScannerContext";
import { useSession } from "@/lib/auth";
import {
	CameraCapture,
	ContainerSide,
	InspectionRecord,
	InspectionStage,
	RateCard,
} from "@/types/cdd";
import {
	describeIso,
	formatCurrency,
	getDefectColor,
} from "@/lib/iso6346";
import { ImageFrame } from "@/components/ImageFrame";
import { DamageBreakdown } from "@/components/DamageBreakdown";
import { RustOverlay } from "@/components/RustOverlay";
import { reviewTotals } from "@/lib/damage-review";
import { describeBars } from "@/lib/locking-bars";
import { canCorrect, findPreviousScan, scanName } from "@/lib/pairing";
import { ConditionSummary, LockingBarTable } from "@/components/Condition";
import { RateNote } from "@/components/RateNote";
import { DamageOutline, hasOutline } from "@/components/DamageOutline";
import type { RateVersion } from "@/lib/rates";
import {
	ContainerMark,
	Loading,
	NoScans,
	RiskChip,
	StatusTag,
	Tabs,
	btn,
	fieldInline,
} from "@/components/ui";

const SIDES: ContainerSide[] = ["LEFT", "TOP", "RIGHT", "REAR"];
const SIDE_LABEL: Record<ContainerSide, string> = {
	LEFT: "Left side",
	TOP: "Roof",
	RIGHT: "Right side",
	REAR: "Rear end",
};

/** Data yang disandingkan antara scan masuk dan keluar. */
const PAIR_ROWS: [string, (scan: InspectionRecord) => React.ReactNode][] = [
	["Scanned", (s) => s.surveyDate],
	["Gate", (s) => s.gateName],
	["ISO code", (s) => describeIso(s)],
	["Trailer plate", (s) => s.trailerPlate || "Not recorded"],
	["Captured by", (s) => s.capturedBy],
	["Status", (s) => s.status],
	["Locking bars", (s) => describeBars(s.captures.REAR.lockingBars)],
	["Findings", (s) => SIDES.reduce((n, side) => n + s.captures[side].defects.length, 0)],
];

/** Foto satu sisi, dengan atau tanpa tanda kerusakannya. */
function ReportPhoto({ capture, label, marked }: { capture: CameraCapture; label: string; marked: boolean }) {
	return (
		<ImageFrame
			src={capture.imageUrl}
			alt={label}
			width={capture.width}
			height={capture.height}
			rounded='rounded-md'
			hud={
				<span className='absolute bottom-2 left-2 px-2 py-0.5 rounded bg-paper text-xs font-semibold'>
					{label}
				</span>
			}>
			{marked && capture.rustScan && <RustOverlay scan={capture.rustScan} side={capture.side} />}
			{marked && capture.defects.map((d) => {
				const c = getDefectColor(d.type).stroke;
				return (
					<div
						key={d.id}
						style={{
							left: `${d.bbox.x}%`,
							top: `${d.bbox.y}%`,
							width: `${d.bbox.w}%`,
							height: `${d.bbox.h}%`,
							borderColor: hasOutline(d) ? "transparent" : c,
						}}
						className='absolute z-10 border-2 rounded-[2px]'>
						<DamageOutline defect={d} color={c} />
						<span
							style={{ backgroundColor: c }}
							className='absolute -top-[20px] -left-[2px] min-w-5 h-[18px] px-1 rounded-t-[3px] text-[11px] font-bold flex items-center justify-center text-black'>
							{d.markerNumber}
						</span>
					</div>
				);
			})}
		</ImageFrame>
	);
}

/** Semua kerusakan di satu scan. */
function DamageLog({
	scan,
	title,
	current,
	rateCard,
	rateVersion,
	totals,
}: {
	scan: InspectionRecord;
	title: string;
	/** Scan yang dibuka di Entry vs exit. */
	current: string;
	rateCard: RateCard;
	rateVersion: RateVersion | undefined;
	totals: { totalAreaCm2: number; totalCost: number };
}) {
	const review = reviewTotals(scan, rateCard);

	return (
		<section>
			<div className='flex flex-wrap items-baseline justify-between gap-3 mb-2'>
				<h2 className='font-display text-xl font-semibold'>{title}</h2>
				<span className='text-sm text-ink-3'>
					{review.total === 0 ? "" : review.decided === review.total
						? "Every finding has been decided."
						: `${review.decided} of ${review.total} findings decided; the rest use suggested values.`}
					<Link
						href={`/compare?id=${current}`}
						className='no-print ml-2 inline-flex items-center gap-1 text-harbor font-medium hover:underline'>
						<GitCompare className='w-3.5 h-3.5' />
						Decide in Entry vs exit
					</Link>
				</span>
			</div>
			<DamageBreakdown inspection={scan} rateCard={rateCard} full />
			<p className='mt-4 flex flex-wrap justify-between gap-x-6 border-t-2 border-ink pt-2 text-sm font-semibold'>
				<span>
					Total {totals.totalAreaCm2.toLocaleString("en-US", { maximumFractionDigits: 0 })} cm²,{" "}
					{review.tolerated} normal wear, estimate {formatCurrency(totals.totalCost, rateCard.currency)}
				</span>
				<span className='text-harbor'>
					To charge {formatCurrency(review.billableCost, rateCard.currency)}
				</span>
			</p>
			<RateNote version={rateVersion} />
		</section>
	);
}

function ReportContent() {
	const searchParams = useSearchParams();
	const {
		inspections,
		loadState,
		activeInspectionId,
		rateCardOf,
		rateVersionOf,
		setActiveInspectionId,
		getInspectionTotals,
		updateInspectionStatus,
	} = useScanner();
	const session = useSession();

	// ✅ SEMUA HOOKS DI ATAS — urutan sama setiap render
	const [selectedId, setSelectedId] = useState(
		searchParams.get("id") ?? "",
	);

	const [photos, setPhotos] = useState<"marked" | "plain" | "both">("marked");

	const report = useMemo(
		() =>
			inspections.find((i) => i.id === (selectedId || activeInspectionId)) ??
			inspections[0],
		[inspections, selectedId, activeInspectionId],
	);

	// Scan masuk dan keluar dari kontainer yang sama, urut waktu. Yang belum ada tetap diberi tempat.
	const pair = useMemo<{ stage: InspectionStage; scan?: InspectionRecord }[]>(() => {
		if (!report) return [];
		const of = (scan: InspectionRecord) => ({ stage: scan.stage, scan });
		const before = findPreviousScan(report, inspections);
		if (before) return [of(before), of(report)];
		const later = inspections.find(
			(i) => findPreviousScan(i, inspections)?.id === report.id,
		);
		if (later) return [of(report), of(later)];
		if (report.stage === "At Entry") return [of(report), { stage: "At Exit" }];
		if (report.stage === "At Exit") return [of(report), { stage: "At Entry" }];
		return [of(report)];
	}, [report, inspections]);
	const other = pair.find((p) => p.scan && p.scan.id !== report?.id)?.scan;
	const missing = pair.find((p) => !p.scan)?.stage;

	const totals = getInspectionTotals(report);
	const rateCard = rateCardOf(report);
	const review = reviewTotals(report, rateCard);

	const sidesWithPhotos = useMemo(() => {
		if (!report) return [];
		return SIDES.filter((s) => pair.some((p) => p.scan?.captures[s]?.imageUrl));
	}, [report, pair]);

	const meta: [string, React.ReactNode][] = report
		? [
				["Report number", report.reportNumber],
				["Survey date", report.surveyDate],
				["Stage", report.stage],
				["Source", report.source],
				["Gate", report.gateName],
				["ISO code", describeIso(report)],
				["Trailer plate", report.trailerPlate || "Not recorded"],
				[
					"Seal",
					report.sealStatus === "N/A" ? "Not checked" : report.sealStatus,
				],
				[
					"Hazmat placard",
					report.hazmatStatus === "N/A" ? "Not checked" : report.hazmatStatus,
				],
				["Captured by", report.capturedBy],
				...(pair.length === 1
					? ([["Locking bars", describeBars(report.captures.REAR.lockingBars)]] as [string, React.ReactNode][])
					: []),
				...(report.reviewedBy
					? ([[
							report.status === "Approved" ? "Approved by" : "Flagged by",
							`${report.reviewedBy}, ${report.reviewedAt}`,
						]] as [string, React.ReactNode][])
					: []),
			]
		: [];

	// ✅ EARLY RETURN SETELAH SEMUA HOOKS
	if (!report) return <NoScans state={loadState} />;

	return (
		<div className='space-y-5'>
			<div className='no-print flex flex-wrap items-center justify-between gap-3'>
				<div className='flex items-center gap-3'>
					<h1 className='font-display text-2xl font-semibold whitespace-nowrap'>
						Survey report
					</h1>
					<label className='sr-only' htmlFor='report-select'>
						Choose report
					</label>
					<select
						id='report-select'
						value={report.id}
						onChange={(e) => setSelectedId(e.target.value)}
						className={`${fieldInline}`}>
						{inspections.map((item) => (
							<option key={item.id} value={item.id}>
								{scanName(item)}, {item.stage}, {item.reportNumber}
							</option>
						))}
					</select>
				</div>
				<div className='flex flex-wrap items-center gap-2'>
					{session?.supervisor && report.status !== "Approved" && (
						<button
							type='button'
							onClick={() => updateInspectionStatus(report.id, "Flagged")}
							disabled={report.status === "Flagged"}
							className={`${btn.secondary} hover:border-stop hover:text-stop`}>
							<AlertTriangle className='w-4 h-4' />
							{report.status === "Flagged" ? "Flagged" : "Flag"}
						</button>
					)}
					{canCorrect(report, session) && report.status !== "Approved" && (
						<Link
							href='/review'
							onClick={() => setActiveInspectionId(report.id)}
							className={btn.secondary}>
							<ListChecks className='w-4 h-4' />
							Final check
						</Link>
					)}
					<button
						type='button'
						onClick={() => window.print()}
						className={btn.primary}>
						<Printer className='w-4 h-4' />
						Print or save PDF
					</button>
				</div>
			</div>

			<article className='print-sheet max-w-5xl mx-auto bg-paper border border-line rounded-[10px] fade-in p-6 md:p-10 space-y-8'>
				<header className='flex flex-wrap items-start justify-between gap-6 pb-6 border-b-4 border-harbor'>
					<div>
						<TelkomLogo className='h-14 mb-5' />
						<div className='text-sm font-semibold text-harbor'>
							Equipment interchange condition survey
						</div>
						<div className='mt-2'>
							<ContainerMark id={report.containerId} size='lg' />
						</div>
					</div>
					<div className='flex flex-col items-end gap-2'>
						<RiskChip risk={report.riskLevel} />
						<StatusTag status={report.status} />
					</div>
				</header>

				<dl className='grid grid-cols-1 sm:grid-cols-2 gap-x-10 text-sm'>
					{meta.map(([k, v]) => (
						<div
							key={k}
							className='flex justify-between gap-4 py-2 border-b border-line'>
							<dt className='text-ink-3'>{k}</dt>
							<dd className='text-right font-medium text-ink'>{v}</dd>
						</div>
					))}
				</dl>

				{pair.length === 2 && (
					<section>
						<h2 className='font-display text-xl font-semibold mb-2'>
							Entry and exit
						</h2>
						{pair[0].scan && pair[1].scan && (
							<div className='mb-4 space-y-4'>
								<ConditionSummary before={pair[0].scan} after={pair[1].scan} />
								<LockingBarTable before={pair[0].scan} after={pair[1].scan} />
							</div>
						)}
						<table className='w-full table-fixed text-left text-sm'>
							<thead>
								<tr className='border-y-2 border-ink text-ink'>
									<th className='py-2 pr-3 font-semibold w-1/4'>
										<span className='sr-only'>Detail</span>
									</th>
									{pair.map(({ stage, scan }) => (
										<th key={stage} className='py-2 pr-3 font-semibold'>
											{stage}
											{scan?.id === report.id && (
												<span className='ml-1.5 font-normal text-ink-3'>
													this report
												</span>
											)}
										</th>
									))}
								</tr>
							</thead>
							<tbody className='divide-y divide-line'>
								{PAIR_ROWS.map(([label, value]) => (
									<tr key={label}>
										<th className='py-2 pr-3 font-normal text-ink-3'>{label}</th>
										{pair.map(({ stage, scan }) => (
											<td key={stage} className='py-2 pr-3 font-medium break-words'>
												{scan ? value(scan) : <span className='text-ink-3 font-normal'>Not scanned yet</span>}
											</td>
										))}
									</tr>
								))}
								<tr>
									<th className='py-2 pr-3 font-normal text-ink-3'>Repair estimate</th>
									{pair.map(({ stage, scan }) => (
										<td key={stage} className='py-2 pr-3 font-medium'>
											{scan ? (
												formatCurrency(getInspectionTotals(scan).totalCost, rateCard.currency)
											) : (
												<span className='text-ink-3 font-normal'>Not scanned yet</span>
											)}
										</td>
									))}
								</tr>
							</tbody>
						</table>
						{missing && (
							<p className='mt-2 text-sm text-ink-3'>
								There is no {missing.toLowerCase()} scan of {report.containerId || "this container"} yet.
								<Link
									href='/scan'
									className='no-print ml-1 text-harbor font-medium hover:underline'>
									Upload photos with stage {missing.toLowerCase()}
								</Link>
							</p>
						)}
						{other && (
							<button
								type='button'
								onClick={() => setSelectedId(other.id)}
								className='no-print mt-2 text-sm text-harbor font-medium hover:underline'>
								Open the {other.stage.toLowerCase()} report
							</button>
						)}
					</section>
				)}

				<section className='grid grid-cols-2 md:grid-cols-4 border border-line rounded-lg divide-x divide-line'>
					<div className='p-4'>
						<div className='text-sm text-ink-3'>Findings</div>
						<div className='font-display text-3xl font-semibold'>
							{totals.totalDefects}
							{totals.newDefectsCount > 0 && (
								<span className='ml-2 text-base font-semibold text-signal-700'>
									{totals.newDefectsCount} new
								</span>
							)}
						</div>
					</div>
					<div className='p-4'>
						<div className='text-sm text-ink-3'>Damaged area</div>
						<div className='font-display text-3xl font-semibold'>
							{totals.totalAreaCm2.toLocaleString("en-US", {
								maximumFractionDigits: 0,
							})}
							<span className='ml-1 text-lg text-ink-2'>cm²</span>
						</div>
					</div>
					<div className='p-4'>
						<div className='text-sm text-ink-3'>Repair estimate</div>
						<div className='font-display text-3xl font-semibold'>
							{formatCurrency(totals.totalCost, rateCard.currency)}
						</div>
					</div>
					<div className='p-4'>
						<div className='text-sm text-ink-3'>Amount to charge</div>
						<div className='font-display text-3xl font-semibold text-harbor'>
							{formatCurrency(review.billableCost, rateCard.currency)}
						</div>
						<div className='text-xs text-ink-3'>
							{review.billableCount} of {review.total} findings
						</div>
					</div>
				</section>

				{pair.map(({ stage, scan }) =>
					scan ? (
						<DamageLog
							key={stage}
							scan={scan}
							title={pair.length === 2 ? `Damage log, ${stage.toLowerCase()}` : "Damage log"}
							current={pair[1]?.scan?.id ?? scan.id}
							rateCard={rateCardOf(scan)}
							rateVersion={rateVersionOf(scan)}
							totals={getInspectionTotals(scan)}
						/>
					) : (
						<section key={stage}>
							<h2 className='font-display text-xl font-semibold mb-2'>
								Damage log, {stage.toLowerCase()}
							</h2>
							<p className='rounded-md border border-dashed border-line-strong p-4 text-center text-sm text-ink-3'>
								Not scanned {stage.toLowerCase()} yet.
							</p>
						</section>
					),
				)}

				<section className='space-y-6'>
					<div className='flex flex-wrap items-center justify-between gap-3'>
						<h2 className='font-display text-xl font-semibold'>
							{pair.length === 2 ? "Photographs, entry and exit" : "Photographs"}
						</h2>
						<Tabs
							label='Photos in this report'
							className='no-print'
							value={photos}
							onChange={setPhotos}
							items={[
								{ id: "marked", label: "Marked" },
								{ id: "plain", label: "Without markers" },
								{ id: "both", label: "Both" },
							]}
						/>
					</div>
					{sidesWithPhotos.map((side) => {
						// Foto samping sangat lebar, jadi ditumpuk supaya kerusakannya tetap terbaca
						const wide = pair.some(({ scan }) => {
							const c = scan?.captures[side];
							return c?.width && c.height && c.width / c.height > 2.5;
						});
						return (
							<figure key={side} className='break-inside-avoid space-y-2'>
								<figcaption className='font-semibold'>{SIDE_LABEL[side]}</figcaption>
								<div
									className={`grid grid-cols-1 gap-3 ${pair.length === 2 && !wide ? "md:grid-cols-2 print:grid-cols-2" : ""}`}>
									{pair.map(({ stage, scan }) => (
										<div key={stage} className='space-y-2'>
											{scan?.captures[side].imageUrl ? (
												(photos === "both" && scan.captures[side].defects.length > 0 ? [true, false] : [photos !== "plain"]).map((marked) => (
													<ReportPhoto
														key={String(marked)}
														capture={scan.captures[side]}
														label={`${stage}, ${scan.surveyDate}${marked || scan.captures[side].defects.length === 0 ? "" : ", without markers"}`}
														marked={marked}
													/>
												))
											) : (
												<p className='min-h-24 rounded-md border border-dashed border-line-strong p-4 flex items-center justify-center text-center text-sm text-ink-3'>
													{scan
														? `No photo of this side in the ${stage.toLowerCase()} scan.`
														: `Not scanned ${stage.toLowerCase()} yet.`}
												</p>
											)}
											{scan && scan.captures[side].defects.length > 0 && (
												<ul className='flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-2'>
													{scan.captures[side].defects.map((d) => (
														<li key={d.id}>
															<strong className='text-ink'>{d.markerNumber}</strong>{" "}
															{d.label}
														</li>
													))}
												</ul>
											)}
										</div>
									))}
								</div>
							</figure>
						);
					})}
				</section>

				<footer className='space-y-8 pt-8 text-sm text-ink-3'>
					{pair.map(({ stage, scan }) => (
						<div key={stage} className='break-inside-avoid grid grid-cols-2 gap-10'>
							<div className='pt-2 border-t border-ink-3'>
								{pair.length === 2 && `${stage}, `}
								{pair.length === 2 ? "surveyor" : "Surveyor"}
								{scan ? `, ${scan.capturedBy}` : ""}
							</div>
							<div className='pt-2 border-t border-ink-3'>
								{pair.length === 2 && `${stage}, `}
								{pair.length === 2 ? "approved by" : "Approved by"}
								{scan?.status === "Approved" && ` ${scan.reviewedBy}, ${scan.reviewedAt}`}
							</div>
						</div>
					))}
				</footer>
			</article>
		</div>
	);
}

export default function ReportsPage() {
	return (
		<Suspense fallback={<Loading label='Loading the report' />}>
			<ReportContent />
		</Suspense>
	);
}
