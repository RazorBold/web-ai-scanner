"use client";

import { ImageOff } from "lucide-react";
import { useScanner } from "@/context/ScannerContext";
import { Box, DataRow, StatusTag } from "@/components/ui";
import { formatCurrency } from "@/lib/iso6346";
import type { ContainerSide, InspectionRecord } from "@/types/cdd";

export const VIEWS: { side: ContainerSide; label: string }[] = [
	{ side: "LEFT", label: "Left" },
	{ side: "TOP", label: "Roof" },
	{ side: "RIGHT", label: "Right" },
	{ side: "REAR", label: "Rear end" },
];

/** Right column, top: all four sides at once, with what was found on each. */
export function PortalCameras({ scan }: { scan: InspectionRecord }) {
	const { activeSide, setActiveSide, getSideTotals, rateCardOf } = useScanner();
	const { currency } = rateCardOf(scan);
	return (
		<Box title='Portal cameras' bodyClassName='p-3'>
			<div className='grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 gap-2.5'>
				{VIEWS.map(({ side, label }) => {
					const capture = scan.captures[side];
					const photo = Boolean(capture?.imageUrl);
					const { count, cost } = getSideTotals(scan, side);
					const hasNew = capture?.defects.some((d) => d.isNewDamage) ?? false;
					const selected = activeSide === side;
					const wide = capture?.width && capture.height && capture.width / capture.height > 2;
					return (
						<button
							key={side}
							type='button'
							onClick={() => setActiveSide(side)}
							aria-pressed={selected}
							className={`text-left rounded-md overflow-hidden border-2 transition-colors ${selected ? "border-brand bg-harbor-50" : "border-line hover:border-line-strong"}`}>
							<span className='relative block aspect-[4/3] bg-stage'>
								{photo ? (
									// eslint-disable-next-line @next/next/no-img-element
									<img
										src={capture.imageUrl}
										alt={`${label} camera`}
										loading='lazy'
										decoding='async'
										className={`absolute inset-0 w-full h-full ${wide ? "object-contain" : "object-cover"}`}
									/>
								) : (
									<span className='absolute inset-0 flex items-center justify-center'>
										<ImageOff className='w-5 h-5 text-white/50' aria-hidden='true' />
									</span>
								)}
								{count > 0 && (
									<span
										title={hasNew ? "Includes new damage" : "No new damage"}
										className={`absolute top-1.5 right-1.5 h-5 min-w-5 px-1 rounded text-xs font-bold flex items-center justify-center ${hasNew ? "bg-brand text-white" : "bg-white text-black"}`}>
										{count}
									</span>
								)}
							</span>
							<span className='block px-2 py-1.5 leading-tight'>
								<span className='block text-sm font-semibold text-ink'>{label}</span>
								<span className={`mt-0.5 block text-xs ${photo && count === 0 ? "text-ok" : count > 0 ? "text-signal-700" : "text-ink-3"}`}>
									{!photo ? "No photo" : count === 0 ? "No damage found" : `${count} ${count === 1 ? "finding" : "findings"}`}
								</span>
								<span className='block text-xs tabular-nums text-ink-2'>{photo ? formatCurrency(cost, currency) : "Not checked"}</span>
							</span>
						</button>
					);
				})}
			</div>
		</Box>
	);
}

/** Right column, bottom: where this record came from and who decided on it. */
export function InspectionDetails({ scan }: { scan: InspectionRecord }) {
	return (
		<Box title='Inspection details' bodyClassName='px-4 py-1'>
			<dl>
				<DataRow label='Report ID'>{scan.reportNumber}</DataRow>
				<DataRow label='Survey date'>{scan.surveyDate}</DataRow>
				<DataRow label='Source'>{scan.source}</DataRow>
				<DataRow label='Captured by'>{scan.capturedBy}</DataRow>
				<DataRow label='Manager'>
					{scan.reviewedBy ? (
						<>
							{scan.reviewedBy}
							<span className='block text-xs text-ink-3'>{scan.reviewedAt}</span>
						</>
					) : (
						<span className='text-ink-3'>Not decided yet</span>
					)}
				</DataRow>
				<DataRow label='Status'>
					<StatusTag status={scan.status} />
				</DataRow>
			</dl>
		</Box>
	);
}
