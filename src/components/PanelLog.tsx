import React from 'react';
import type { InspectionRecord, RateCard } from '@/types/cdd';
import { calculateDefectCost, formatCurrency } from '@/lib/iso6346';
import { reviewOf } from '@/lib/damage-review';
import { PANEL_NAME, PANEL_SIDES, panelCode, sideSizeCm } from '@/lib/rust';

const SIDE_NAME = { LEFT: 'Left side', RIGHT: 'Right side', TOP: 'Roof' } as const;

/** Rust found on each of the 12 panels, L1-L4, R1-R4 and T1-T4, laid out as they sit on the container. */
export function PanelLog({ inspection, rateCard }: { inspection: InspectionRecord; rateCard: RateCard }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      {PANEL_SIDES.map((side) => {
        const capture = inspection.captures[side];
        const scanned = Boolean(capture?.width);
        const size = sideSizeCm(inspection.isoCode, side);
        return (
          <section key={side} aria-label={`Rust panels on the ${SIDE_NAME[side].toLowerCase()}`} className="break-inside-avoid min-w-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 mb-1.5">
              <h3 className="font-semibold text-ink">{SIDE_NAME[side]}</h3>
              <span className="text-xs text-ink-3">
                {size ? `${size[0]} × ${size[1]} cm` : `Unknown ISO code "${inspection.isoCode}"`}
              </span>
            </div>
            <ol className="grid grid-cols-2 gap-1.5">
              {[1, 2, 3, 4].map((n) => {
                const found = (capture?.defects ?? []).filter((d) => d.type === 'RUST' && d.panelSection === n);
                const fresh = found.filter((d) => d.isNewDamage).length;
                const area = found.reduce((sum, d) => sum + d.areaCm2, 0);
                const charged = found
                  .filter((d) => reviewOf(d, rateCard.measure).billable)
                  .reduce((sum, d) => sum + calculateDefectCost(d, rateCard), 0);
                const rust = capture?.rustScan?.panels.find((p) => p.index === n);
                return (
                  <li
                    key={n}
                    title={PANEL_NAME[n]}
                    className={`rounded-md border px-2.5 py-2 text-xs leading-snug ${fresh ? 'border-signal bg-signal-50' : 'border-line'}`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <strong className="font-display text-base text-ink">{panelCode(side, n)}</strong>
                      {rust && <span className={`tabular-nums ${rust.over ? 'font-semibold text-stop' : 'text-ink-2'}`}>{rust.pct.toFixed(1)}%</span>}
                    </div>
                    {!scanned ? (
                      <div className="text-ink-3">Not scanned</div>
                    ) : found.length === 0 ? (
                      rust ? <div className="text-ok">Under the {capture.rustScan!.thresholdPct}% limit</div> : <div className="text-ink-3">No rust on file</div>
                    ) : (
                      <>
                        <div className="text-ink-2">
                          {Math.round(area).toLocaleString('en-US')} cm²
                          {fresh > 0 && <span className="font-semibold text-signal-700">, new</span>}
                        </div>
                        {charged > 0 && <div className="font-semibold text-ink">{formatCurrency(charged, rateCard.currency)} charged</div>}
                      </>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
