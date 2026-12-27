"use client";

import { CountUp } from "@/components/CountUp";
import { Box, DataRow } from "@/components/ui";
import { classColor, type ClassGroup } from "@/lib/damage-class";
import { SIDES } from "@/lib/damage-review";
import { formatCurrency } from "@/lib/iso6346";
import type { CurrencyCode, InspectionRecord } from "@/types/cdd";

/** Left column, bottom: what each kind of damage costs. Picking one shows only that kind on the page. */
export function DamageClasses({ scan, groups, picked, onPick, currency }: {
	scan: InspectionRecord;
	groups: ClassGroup[];
	picked?: ClassGroup;
	/** Null shows everything again. */
	onPick: (id: string | null) => void;
	currency: CurrencyCode;
}) {
	const shown = picked ? [picked] : groups;
	const measured = SIDES.some((s) => scan.captures[s].rustScan);
	const note = (g: ClassGroup) =>
		g.defects.length > 0
			? `${g.defects.length} found, ${g.fresh} new`
			: !g.detected
				? "None marked, AI not ready"
				: g.id === "rust" && measured
					? "No panel over the limit"
					: "None recorded";
	return (
		<Box title='Damage and repair'>
			<div role='group' aria-label='Show damage type' className='space-y-1.5'>
				{groups.map((g) => {
					const on = picked?.id === g.id;
					return (
						<button
							key={g.id}
							type='button'
							aria-pressed={on}
							onClick={() => onPick(on ? null : g.id)}
							className={`w-full flex items-center gap-2.5 rounded-md border px-2.5 py-2 text-left text-sm transition-colors ${on ? "border-harbor bg-harbor-50" : "border-line hover:border-line-strong"}`}>
							<span className='w-3 h-3 rounded-sm shrink-0' style={{ backgroundColor: classColor(g) }} />
							<span className='flex-1 min-w-0'>
								<span className='block font-semibold text-ink'>{g.label}</span>
								<span className='block text-xs text-ink-2'>{note(g)}</span>
							</span>
							<span className='text-right tabular-nums'>
								<span className='block font-semibold text-ink'>{formatCurrency(g.charged, currency)}</span>
								<span className='block text-xs text-ink-3'>to charge</span>
							</span>
						</button>
					);
				})}
			</div>
			<dl className='mt-3'>
				<DataRow label={picked ? `${picked.label}, all sides` : "Findings, all sides"} strong>
					{shown.reduce((n, g) => n + g.defects.length, 0)}
				</DataRow>
				<DataRow label='Repair estimate' strong>
					{formatCurrency(shown.reduce((sum, g) => sum + g.costTotal, 0), currency)}
				</DataRow>
			</dl>
			<div className='mt-3 rounded-md bg-harbor-50 px-3 py-2.5'>
				<div className='text-sm text-harbor-700'>{picked ? `${picked.label}, to charge` : "Total to charge"}</div>
				<div className='font-display text-[1.75rem] leading-tight font-semibold text-harbor'>
					<CountUp value={shown.reduce((sum, g) => sum + g.charged, 0)} format={(n) => formatCurrency(n, currency)} />
				</div>
				<div className='text-xs text-ink-2'>New damage that needs repair.</div>
			</div>
		</Box>
	);
}
