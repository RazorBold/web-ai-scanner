"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { btn, fieldInline } from "@/components/ui";
import { MARKABLE_TYPES, SEVERITY_ORDER, SEVERITY_WORD, typeWord } from "@/lib/damage-review";
import { calculateDefectCost, formatCurrency } from "@/lib/iso6346";
import { assessMeasured, estimateAreaCm2, estimateLengthCm, showsLength, takesDepth } from "@/lib/measure";
import type { CameraCapture, DefectItem, DefectType, RateCard, SeverityLevel } from "@/types/cdd";

export type MarkerBox = { x: number; y: number; w: number; h: number };
export type MarkerDetails = Pick<DefectItem, "type" | "severity" | "areaCm2" | "lengthCm" | "depthMm" | "toMetal" | "isNewDamage">;

function Unit({ children, unit }: { children: React.ReactNode; unit: string }) {
	return (
		<span className='relative inline-block'>
			{children}
			<span className='absolute right-3 top-1/2 -translate-y-1/2 text-ink-3'>{unit}</span>
		</span>
	);
}

/** Asks what a box drawn by hand contains, and shows its price before it is saved. */
export function MarkerForm({ box, capture, isoCode, rateCard, type, onType, saving, onRedraw, onCancel, onSave }: {
	box: MarkerBox;
	capture: CameraCapture;
	isoCode: string;
	rateCard: RateCard;
	/** Kept by the page, so marking five dents does not mean choosing Dent five times. */
	type: DefectType;
	onType: (type: DefectType) => void;
	saving: boolean;
	onRedraw: () => void;
	onCancel: () => void;
	onSave: (details: MarkerDetails) => void;
}) {
	const [chosen, setChosen] = useState<SeverityLevel>("MINOR");
	const [isNew, setIsNew] = useState(true);
	const [length, setLength] = useState("");
	const [depth, setDepth] = useState("");
	const [bareMetal, setBareMetal] = useState(false);

	const areaCm2 = estimateAreaCm2(box, capture, isoCode);
	const estimatedLength = estimateLengthCm(box, capture, isoCode);
	const size = {
		type,
		lengthCm: length === "" ? estimatedLength : Math.max(0, Number(length)),
		depthMm: takesDepth(type) && depth !== "" ? Math.max(0, Number(depth)) : undefined,
		toMetal: type === "SCRATCH" ? bareMetal : undefined,
	};
	const measured = assessMeasured(size, rateCard.measure);
	const severity = measured?.severity ?? chosen;
	const cost = calculateDefectCost({ ...size, areaCm2, severity }, rateCard);

	return (
		<div className='mb-3 rounded-md border border-harbor/50 bg-harbor-50 p-3'>
			<div className='flex flex-wrap items-end gap-3'>
				<label className='text-sm'>
					<span className='block mb-1 text-ink-2'>Type</span>
					<select value={type} onChange={(e) => onType(e.target.value as DefectType)} className={fieldInline}>
						{MARKABLE_TYPES.map((t) => (
							<option key={t} value={t}>{typeWord(t)}</option>
						))}
					</select>
				</label>
				<label className='text-sm'>
					<span className='block mb-1 text-ink-2'>How bad</span>
					<select
						value={severity}
						onChange={(e) => setChosen(e.target.value as SeverityLevel)}
						disabled={Boolean(measured)}
						title={measured ? `Set by the ${measured.basis}` : undefined}
						className={`${fieldInline} disabled:bg-yard disabled:text-ink-2`}>
						{SEVERITY_ORDER.map((s) => (
							<option key={s} value={s}>{SEVERITY_WORD[s][0].toUpperCase() + SEVERITY_WORD[s].slice(1)}</option>
						))}
					</select>
				</label>
				{showsLength(type) && (
					<label className='text-sm'>
						<span className='block mb-1 text-ink-2'>Length</span>
						<Unit unit='cm'>
							<input
								type='number'
								min={0}
								step={0.5}
								value={length}
								placeholder={String(estimatedLength)}
								onChange={(e) => setLength(e.target.value)}
								className={`${fieldInline} w-28 pr-9`}
							/>
						</Unit>
					</label>
				)}
				{takesDepth(type) && (
					<label className='text-sm'>
						<span className='block mb-1 text-ink-2'>Depth</span>
						<Unit unit='mm'>
							<input
								type='number'
								min={0}
								placeholder='Not measured'
								value={depth}
								onChange={(e) => setDepth(e.target.value)}
								className={`${fieldInline} w-40 pr-10`}
							/>
						</Unit>
					</label>
				)}
				{type === "SCRATCH" && (
					<label className='h-9 inline-flex items-center gap-2 text-sm cursor-pointer'>
						<input type='checkbox' checked={bareMetal} onChange={(e) => setBareMetal(e.target.checked)} className='w-4 h-4 accent-harbor' />
						Down to bare metal
					</label>
				)}
				<label className='h-9 inline-flex items-center gap-2 text-sm cursor-pointer'>
					<input type='checkbox' checked={isNew} onChange={(e) => setIsNew(e.target.checked)} className='w-4 h-4 accent-harbor' />
					New damage
				</label>
			</div>
			{(showsLength(type) || takesDepth(type)) && (
				<p className='mt-2 text-xs text-ink-3'>
					{takesDepth(type)
						? "Photos cannot show depth. Measure it with a straight edge and gauge; leave it empty to price by area."
						: "The length is estimated from the box. Type over it if you measured on the container."}
				</p>
			)}
			<div className='mt-3 flex flex-wrap items-center justify-end gap-2'>
				<span className='mr-auto text-sm text-ink-2'>
					About {Math.round(areaCm2).toLocaleString("en-US")} cm²,{" "}
					<strong className='font-semibold text-ink'>{formatCurrency(cost, rateCard.currency)}</strong>
					{measured && ` (${measured.belowMinimum ? "normal wear, " : ""}${measured.reason})`}
				</span>
				<button type='button' onClick={onRedraw} className={btn.ghost}>Redraw</button>
				<button type='button' onClick={onCancel} className={btn.secondary}>Cancel</button>
				<button
					type='button'
					onClick={() => onSave({ ...size, severity, areaCm2, isNewDamage: isNew })}
					disabled={saving}
					className={btn.primary}>
					<Check className='w-4 h-4' />
					Save marker
				</button>
			</div>
		</div>
	);
}
