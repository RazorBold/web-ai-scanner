"use client";

import React, { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { TelkomLogo } from "@/components/Theme";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, Check, GitCompare, Printer } from "lucide-react";
import { useScanner } from "@/context/ScannerContext";
import { CameraCapture, ContainerSide, DefectItem } from "@/types/cdd";
import {
	calculateDefectCost,
	describeIso,
	formatCurrency,
	getDefectColor,
} from "@/lib/iso6346";
import { ImageFrame } from "@/components/ImageFrame";
import { showsLength, takesDepth } from "@/lib/measure";
import { reviewOf, reviewTotals } from "@/lib/damage-review";
import { findPreviousScan } from "@/lib/pairing";
import {
	ContainerMark,
	NoScans,
	RiskChip,
	StatusTag,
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

/** Foto satu sisi beserta tanda kerusakannya. */
function MarkedPhoto({ capture, label }: { capture: CameraCapture; label: string }) {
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
			{capture.defects.map((d) => {
				const c = getDefectColor(d.type, d.severity).stroke;
				return (
					<div
						key={d.id}
						style={{
							left: `${d.bbox.x}%`,
							top: `${d.bbox.y}%`,
							width: `${d.bbox.w}%`,
							height: `${d.bbox.h}%`,
							borderColor: c,
						}}
						className='absolute border-2 rounded-[2px]'>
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

function ReportContent() {
	const searchParams = useSearchParams();
	const {
		inspections,
		loadState,
		activeInspectionId,
		rateCard,
		updateInspectionStatus,
		getInspectionTotals,
	} = useScanner();

	// ✅ SEMUA HOOKS DI ATAS — urutan sama setiap render
	const [selectedId, setSelectedId] = useState(
		searchParams.get("id") ?? "",
	);

	const report = useMemo(
		() =>
			inspections.find((i) => i.id === (selectedId || activeInspectionId)) ??
			inspections[0],
		[inspections, selectedId, activeInspectionId],
	);

	// Scan sebelumnya dari kontainer yang sama, dan scan sesudahnya kalau laporan ini justru yang before
	const { before, later } = useMemo(
		() => ({
			before: report ? findPreviousScan(report, inspections) : null,
			later: report
				? inspections.find(
						(i) => findPreviousScan(i, inspections)?.id === report.id,
					)
				: undefined,
		}),
		[report, inspections],
	);

	const totals = getInspectionTotals(report);
	const review = reviewTotals(report, rateCard);

	const allDefects = useMemo(() => {
		const items: DefectItem[] = [];
		for (const s of SIDES) {
			const cap = report?.captures[s];
			if (cap?.defects) items.push(...cap.defects);
		}
		return items;
	}, [report]);

	const sidesWithPhotos = useMemo(() => {
		if (!report) return [];
		return SIDES.filter((s) => report.captures[s]?.imageUrl);
	}, [report]);

	const meta: [string, React.ReactNode][] = report
		? [
				["Report number", report.reportNumber],
				["Survey date", report.surveyDate],
				["Entry date", report.entryDate],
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
					<h1 className='font-display text-3xl font-semibold whitespace-nowrap'>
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
								{item.containerId}, {item.stage}, {item.reportNumber}
							</option>
						))}
					</select>
				</div>
				<div className='flex flex-wrap items-center gap-2'>
					<button
						type='button'
						onClick={() => updateInspectionStatus(report.id, "Flagged")}
						disabled={report.status !== "To Be Reviewed"}
						className={`${btn.secondary} hover:border-stop hover:text-stop`}>
						<AlertTriangle className='w-4 h-4' />
						{report.status === "Flagged" ? "Flagged" : "Flag"}
					</button>
					<button
						type='button'
						onClick={() => updateInspectionStatus(report.id, "Approved")}
						className={btn.secondary}
						disabled={report.status === "Approved"}>
						<Check className='w-4 h-4' />
						{report.status === "Approved" ? "Approved" : "Approve"}
					</button>
					<button
						type='button'
						onClick={() => window.print()}
						className={btn.primary}>
						<Printer className='w-4 h-4' />
						Print or save PDF
					</button>
				</div>
			</div>

			<article className='print-sheet max-w-5xl mx-auto bg-paper border border-line rounded-[10px] shadow-xl shadow-black/10 fade-in p-6 md:p-10 space-y-8'>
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

				<section>
					<div className='flex flex-wrap items-baseline justify-between gap-3 mb-2'>
						<h2 className='font-display text-xl font-semibold'>Damage log</h2>
						<span className='text-sm text-ink-3'>
							{review.decided === review.total
								? "Every finding has been decided."
								: `${review.decided} of ${review.total} findings decided; the rest use suggested values.`}
							<Link
								href={`/compare?id=${report.id}`}
								className='no-print ml-2 inline-flex items-center gap-1 text-harbor font-medium hover:underline'>
								<GitCompare className='w-3.5 h-3.5' />
								Decide in Entry vs exit
							</Link>
						</span>
					</div>
					<table className='w-full text-left text-sm'>
						<thead>
							<tr className='border-y-2 border-ink text-ink'>
								<th className='py-2 pr-3 font-semibold w-10'>No.</th>
								<th className='py-2 pr-3 font-semibold'>Finding</th>
								<th className='py-2 pr-3 font-semibold'>Where</th>
								<th className='py-2 pr-3 font-semibold'>Since</th>
								<th className='py-2 pr-3 font-semibold text-right'>
									Area, cm²
								</th>
								<th className='py-2 pr-3 font-semibold'>Condition</th>
								<th className='py-2 pr-3 font-semibold text-right'>Estimate</th>
								<th className='py-2 font-semibold text-right'>Charged</th>
							</tr>
						</thead>
						<tbody className='divide-y divide-line'>
							{allDefects.length === 0 ? (
								<tr>
									<td colSpan={8} className='py-6 text-center text-ink-2'>
										No damage recorded in this survey.
									</td>
								</tr>
							) : (
								allDefects.map((d, idx) => {
									const r = reviewOf(d, rateCard.measure);
									const cost = calculateDefectCost(d, rateCard);
									return (
										<tr key={d.id}>
											<td className='py-2 pr-3'>
												<span
													className='inline-flex w-6 h-6 rounded text-xs font-bold items-center justify-center text-black'
													style={{
														backgroundColor: getDefectColor(d.type, d.severity)
															.stroke,
													}}>
													{d.markerNumber || idx + 1}
												</span>
											</td>
											<td className='py-2 pr-3 font-medium'>{d.label}</td>
											<td className='py-2 pr-3 text-ink-2 whitespace-nowrap'>
												{SIDE_LABEL[d.side]}, panel {d.panelSection}
											</td>
											<td className='py-2 pr-3'>
												{d.isNewDamage ? (
													<span className='font-semibold text-signal-700'>
														New
													</span>
												) : (
													<span className='text-ink-3'>
														{d.ageUnknown ? "Not compared" : "Already there"}
													</span>
												)}
											</td>
											<td className='py-2 pr-3 text-right'>
												{d.areaCm2.toFixed(1)}
												{showsLength(d.type) && d.lengthCm != null && (
													<span className='block text-xs text-ink-3 whitespace-nowrap'>
														{d.lengthCm.toFixed(0)} cm long
														{d.toMetal ? ", bare metal" : ""}
													</span>
												)}
												{takesDepth(d.type) && d.depthMm != null && (
													<span className='block text-xs text-ink-3 whitespace-nowrap'>
														{d.depthMm} mm deep
													</span>
												)}
											</td>
											<td className='py-2 pr-3 whitespace-nowrap'>
												{r.tolerated ? (
													<span className='text-ok'>Normal wear</span>
												) : (
													<span className='font-medium'>Needs repair</span>
												)}
											</td>
											<td className='py-2 pr-3 text-right text-ink-2 whitespace-nowrap'>
												{formatCurrency(cost, rateCard.currency)}
											</td>
											<td className='py-2 text-right whitespace-nowrap'>
												{r.billable ? (
													<span className='font-semibold'>
														{formatCurrency(cost, rateCard.currency)}
													</span>
												) : (
													<span className='text-ink-3'>No charge</span>
												)}
											</td>
										</tr>
									);
								})
							)}
						</tbody>
						{allDefects.length > 0 && (
							<tfoot>
								<tr className='border-t-2 border-ink'>
									<td colSpan={4} className='py-2 font-semibold'>
										Total
									</td>
									<td className='py-2 pr-3 text-right font-semibold'>
										{totals.totalAreaCm2.toFixed(1)}
									</td>
									<td className='py-2 pr-3 text-ink-2'>
										{review.tolerated} normal wear
									</td>
									<td className='py-2 pr-3 text-right font-semibold whitespace-nowrap'>
										{formatCurrency(totals.totalCost, rateCard.currency)}
									</td>
									<td className='py-2 text-right font-bold text-harbor whitespace-nowrap'>
										{formatCurrency(review.billableCost, rateCard.currency)}
									</td>
								</tr>
							</tfoot>
						)}
					</table>
				</section>

				<section className='space-y-6'>
					<div>
						<h2 className='font-display text-xl font-semibold'>
							{before ? "Photographs, before and after" : "Photographs"}
						</h2>
						{before ? (
							<p className='mt-1 text-sm text-ink-3'>
								Before: {before.stage.toLowerCase()}, {before.surveyDate}.
								After: {report.stage.toLowerCase()}, {report.surveyDate}. Marker
								numbers in the damage log belong to the after photos.
							</p>
						) : (
							<p className='mt-1 text-sm text-ink-3'>
								There is no earlier entry or exit scan of {report.containerId} to
								show as before.
								{later && (
									<button
										type='button'
										onClick={() => setSelectedId(later.id)}
										className='no-print ml-1 text-harbor font-medium hover:underline'>
										Open the {later.stage.toLowerCase()} report to see both
									</button>
								)}
							</p>
						)}
					</div>
					{sidesWithPhotos.map((side) => {
						const cap = report.captures[side];
						if (!cap) return null;
						const old = before?.captures[side];
						const wide =
							cap.width && cap.height && cap.width / cap.height > 2.5;
						return (
							<figure key={side} className='break-inside-avoid space-y-2'>
								<figcaption className='flex items-baseline justify-between'>
									<span className='font-semibold'>{SIDE_LABEL[side]}</span>
									<span className='text-sm text-ink-3'>
										{cap.timestamp}
									</span>
								</figcaption>
								<div
									className={`grid grid-cols-1 gap-3 ${before && !wide ? "md:grid-cols-2" : ""}`}>
									{before &&
										(old?.imageUrl ? (
											<MarkedPhoto
												capture={old}
												label={`Before, ${before.stage.toLowerCase()}`}
											/>
										) : (
											<p className='min-h-24 rounded-md border border-dashed border-line-strong p-4 flex items-center justify-center text-center text-sm text-ink-3'>
												No photo of this side in the {before.stage.toLowerCase()} scan.
											</p>
										))}
									<MarkedPhoto
										capture={cap}
										label={
											before ? `After, ${report.stage.toLowerCase()}` : report.stage
										}
									/>
								</div>
								{cap.defects.length > 0 && (
									<ul className='flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-2'>
										{cap.defects.map((d) => (
											<li key={d.id}>
												<strong className='text-ink'>{d.markerNumber}</strong>{" "}
												{d.label}
											</li>
										))}
									</ul>
								)}
							</figure>
						);
					})}
				</section>

				<footer className='pt-8 grid grid-cols-2 gap-10 text-sm text-ink-3'>
					<div className='pt-2 border-t border-ink-3'>
						Surveyor, {report.capturedBy}
					</div>
					<div className='pt-2 border-t border-ink-3'>
						Approved by
						{report.status === "Approved" && `, ${report.reviewedBy}`}
					</div>
				</footer>
			</article>
		</div>
	);
}

export default function ReportsPage() {
	return (
		<Suspense fallback={<p className='p-6 text-ink-3'>Loading report…</p>}>
			<ReportContent />
		</Suspense>
	);
}
