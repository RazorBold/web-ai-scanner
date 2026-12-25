"use client";

import React, { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image"; // ← tambah
import { useSearchParams } from "next/navigation";
import { ClipboardCheck, GitCompare, Printer } from "lucide-react";
import { useScanner } from "@/context/ScannerContext";
import { ContainerSide } from "@/types/cdd";
import {
	formatCurrency,
	getDefectColor,
} from "@/lib/iso6346";
import { DamageBreakdown } from "@/components/DamageBreakdown";
import { ImageFrame } from "@/components/ImageFrame";
import { DATASET_CREDIT } from "@/lib/dataset-captures";
import { reviewTotals } from "@/lib/damage-review";
import {
	ContainerMark,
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

function ReportContent() {
	const searchParams = useSearchParams();
	const {
		inspections,
		activeInspectionId,
		rateCard,
		setActiveInspectionId,
		checkOf,
		getInspectionTotals,
	} = useScanner();

	// ✅ SEMUA HOOKS DI ATAS — urutan sama setiap render
	const [selectedId, setSelectedId] = useState(
		searchParams.get("id") ?? activeInspectionId,
	);

	const report = useMemo(
		() => inspections.find((i) => i.id === selectedId) ?? inspections[0],
		[inspections, selectedId],
	);

	const totals = getInspectionTotals(report);
	const review = reviewTotals(report, rateCard);

	const sidesWithPhotos = useMemo(() => {
		if (!report) return [];
		return SIDES.filter((s) => {
			const cap = report.captures[s];
			return (cap?.defects?.length ?? 0) > 0 || s === "LEFT" || s === "REAR";
		});
	}, [report]);

	const meta: [string, React.ReactNode][] = report
		? [
				["Report number", report.reportNumber],
				["Survey date", report.surveyDate],
				["Entry date", report.entryDate],
				["Stage", report.stage],
				["Source", report.source],
				["Gate", report.gateName],
				[
					"ISO code",
					`${report.isoCode}, ${report.capacity} ${report.containerType.toLowerCase()}`,
				],
				["Trailer plate", report.trailerPlate],
				["Carrier", report.carrierType],
				["Seal", report.sealStatus],
				[
					"Hazmat placard",
					report.hazmatStatus === "N/A" ? "None" : report.hazmatStatus,
				],
				["Captured by", `${report.capturedBy}, ${report.contact}`],
				["Manager", report.manager],
			]
		: [];

	// ✅ EARLY RETURN SETELAH SEMUA HOOKS
	if (!report) {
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
					{report.status !== "Approved" && (
						<Link
							href='/review'
							onClick={() => setActiveInspectionId(report.id)}
							className={btn.secondary}>
							<ClipboardCheck className='w-4 h-4' />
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

			<article className='print-sheet max-w-5xl mx-auto bg-paper border border-line rounded-[10px] shadow-[0_1px_2px_rgba(14,34,64,0.06),0_8px_24px_rgba(14,34,64,0.06)] p-6 md:p-10 space-y-8'>
				<header className='flex flex-wrap items-start justify-between gap-6 pb-6 border-b-4 border-harbor'>
					<div>
						{/* ✅ Ganti <img> dengan <Image> */}
						<Image
							src='/brand/telkom-indonesia.png'
							alt='Telkom Indonesia'
							width={720}
							height={390}
							className='h-14 w-auto mb-5'
							priority
						/>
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
							{totals.totalAreaCm2.toLocaleString("id-ID", {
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
						<h2 className='font-display text-xl font-semibold'>Damage by type</h2>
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
					<DamageBreakdown inspection={report} rateCard={rateCard} full />
				</section>

				<section className='space-y-6'>
					<h2 className='font-display text-xl font-semibold'>Photographs</h2>
					{sidesWithPhotos.map((side) => {
						const cap = report.captures[side];
						if (!cap) return null;
						return (
							<figure key={side} className='break-inside-avoid space-y-2'>
								<figcaption className='flex items-baseline justify-between'>
									<span className='font-semibold'>{SIDE_LABEL[side]}</span>
									<span className='text-sm text-ink-3'>
										{cap.cameraId}, {cap.timestamp}
									</span>
								</figcaption>
								<div
									className={`grid grid-cols-1 gap-3 ${cap.width && cap.height && cap.width / cap.height > 2.5 ? "" : "md:grid-cols-2"}`}>
									<ImageFrame
										src={cap.imageUrl}
										alt={`${SIDE_LABEL[side]}, as captured`}
										width={cap.width}
										height={cap.height}
										rounded='rounded-md'
										hud={
											<span className='absolute bottom-2 left-2 px-2 py-0.5 rounded bg-paper text-xs font-semibold'>
												As captured
											</span>
										}
									/>
									<ImageFrame
										src={cap.imageUrl}
										alt={`${SIDE_LABEL[side]}, with damage marked`}
										width={cap.width}
										height={cap.height}
										rounded='rounded-md'
										hud={
											<span className='absolute bottom-2 left-2 px-2 py-0.5 rounded bg-paper text-xs font-semibold'>
												Damage marked
											</span>
										}>
										{cap.defects.map((d) => {
											const c = getDefectColor(d.type).stroke;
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
														className='absolute -top-[20px] -left-[2px] min-w-5 h-[18px] px-1 rounded-t-[3px] text-[11px] font-bold flex items-center justify-center'>
														{d.markerNumber}
													</span>
												</div>
											);
										})}
									</ImageFrame>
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

				<p className='text-xs text-ink-3'>
					Photographs:{" "}
					<a className='underline' href={DATASET_CREDIT.url}>
						{DATASET_CREDIT.name}
					</a>
					, {DATASET_CREDIT.author}, {DATASET_CREDIT.license}.
				</p>

				<footer className='pt-8 grid grid-cols-2 gap-10 text-sm text-ink-3'>
					<div className='pt-2 border-t border-ink-3'>
						Surveyor, {report.capturedBy}
					</div>
					<div className='pt-2 border-t border-ink-3'>
						Approved by, {(report.status === "Approved" && checkOf(report.id).by) || report.manager}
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
