"use client";

import React, { useId, useState } from "react";
import { Check, Pencil, ShieldAlert, X } from "lucide-react";
import { useScanner } from "@/context/ScannerContext";
import { Box, Chip, DataRow, btn, field } from "@/components/ui";
import { SIDES } from "@/lib/damage-review";
import { validateIso6346 } from "@/lib/iso6346";
import { describeBars } from "@/lib/locking-bars";
import type { CameraCapture, InspectionRecord } from "@/types/cdd";

const checked = (value: string) => (value === "N/A" || !value ? "Not checked" : value);

/** The part of the photo a value was read from, so it can be compared at a glance. */
function Crop({ capture, box, fallback }: {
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
	return (
		<div
			className={`${r && r.h > r.w ? "h-40" : "h-12"} rounded-md overflow-hidden bg-stage border border-line flex items-center justify-center`}>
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
					<image href={capture.imageUrl} width={W} height={H} clipPath={`url(#${clipId})`} />
				</svg>
			) : (
				<span className='font-display text-lg font-bold tracking-wide text-white'>{fallback || "Not read"}</span>
			)}
		</div>
	);
}

function CorrectForm({ scan, onClose }: { scan: InspectionRecord; onClose: () => void }) {
	const { updateInspectionOcr } = useScanner();
	const [number, setNumber] = useState(scan.containerId);
	const [iso, setIso] = useState(scan.isoCode);
	const [plate, setPlate] = useState(scan.trailerPlate);
	return (
		<form
			className='space-y-3'
			onSubmit={(e) => {
				e.preventDefault();
				updateInspectionOcr(scan.id, number, iso, plate);
				onClose();
			}}>
			<label className='block text-sm text-ink-2'>
				Container number
				<input autoFocus value={number} onChange={(e) => setNumber(e.target.value)} className={`${field} mt-1`} />
			</label>
			<div className='grid grid-cols-2 gap-2'>
				<label className='block text-sm text-ink-2'>
					ISO code
					<input value={iso} onChange={(e) => setIso(e.target.value)} className={`${field} mt-1`} />
				</label>
				<label className='block text-sm text-ink-2'>
					Trailer plate
					<input value={plate} onChange={(e) => setPlate(e.target.value)} className={`${field} mt-1`} />
				</label>
			</div>
			<div className='flex justify-end gap-2'>
				<button type='button' onClick={onClose} className={btn.ghost}>
					<X className='w-4 h-4' />
					Cancel
				</button>
				<button type='submit' className={btn.primary}>
					<Check className='w-4 h-4' />
					Save
				</button>
			</div>
		</form>
	);
}

/** Left column: who this container is, and how sure we are of it. */
export function InspectionInfo({ scan, locked, className }: { scan: InspectionRecord; locked: boolean; className?: string }) {
	const [editing, setEditing] = useState(false);
	const iso = validateIso6346(scan.containerId);
	const source = SIDES.map((s) => scan.captures[s]).find((c) => c?.ocrBbox) ?? scan.captures.REAR;
	const sealProblem = ["Tampered", "Damaged", "Missing"].includes(scan.sealStatus);

	return (
		<Box
			title='Container'
			className={className}
			action={
				!locked &&
				!editing && (
					<button type='button' onClick={() => setEditing(true)} className={`${btn.ghost} -mr-2`}>
						<Pencil className='w-3.5 h-3.5' />
						Correct OCR
					</button>
				)
			}>
			{editing && !locked ? (
				<CorrectForm scan={scan} onClose={() => setEditing(false)} />
			) : (
				<>
					<div className='grid grid-cols-[1fr_4rem] gap-2'>
						<Crop capture={source} box={source.ocrBbox} fallback={scan.containerId} />
						<Crop capture={source} box={source.isoBbox} fallback={scan.isoCode} />
					</div>
					{!iso.isCheckDigitValid && (
						<p className='mt-2 text-sm font-medium text-signal-700'>
							{scan.containerId
								? `Check digit should be ${iso.expectedCheckDigit ?? "?"}. Compare with the photo before approving.`
								: "The camera could not read the number. Fill it in from the rear photo."}
						</p>
					)}
					<dl className='mt-2'>
						<DataRow label='Check digit'>
							<Chip tone={iso.isCheckDigitValid ? "ok" : "warn"}>{iso.isCheckDigitValid ? "Matches" : "Does not match"}</Chip>
						</DataRow>
						<DataRow label='OCR confidence'>
							{scan.ocrConfidence > 0 ? (
								<Chip tone='ai'>{Math.round(scan.ocrConfidence * 100)}%</Chip>
							) : (
								<span className='text-ink-3'>Not stored</span>
							)}
						</DataRow>
						<DataRow label='ISO code' strong>{scan.isoCode || "Not read"}</DataRow>
						<DataRow label='Type'>{[scan.capacity, scan.containerType].filter(Boolean).join(" ") || "Not known"}</DataRow>
						<DataRow label='Status'>{scan.stage}</DataRow>
						<DataRow label='Trailer plate' strong={Boolean(scan.trailerPlate)}>{scan.trailerPlate || "Not recorded"}</DataRow>
						<DataRow label='Seal'>
							<span className={`inline-flex items-center gap-1.5 ${sealProblem ? "font-semibold text-stop" : ""}`}>
								{sealProblem && <ShieldAlert className='w-4 h-4' />}
								{checked(scan.sealStatus)}
							</span>
						</DataRow>
						<DataRow label='Hazmat placard'>{checked(scan.hazmatStatus)}</DataRow>
						<DataRow label='Locking bars'>{describeBars(scan.captures.REAR.lockingBars)}</DataRow>
					</dl>
				</>
			)}
		</Box>
	);
}
