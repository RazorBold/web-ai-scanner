import React from 'react';
import type { ContainerSide, DefectItem, InspectionRecord, RateCard } from '@/types/cdd';
import { calculateDefectCost, formatCurrency } from '@/lib/iso6346';
import { type ClassGroup, classColor, classRule, explainCharge, explainCost, inspectionGroups } from '@/lib/damage-class';
import { SEVERITY_WORD, reviewOf } from '@/lib/damage-review';
import { PANEL_NAME, rustLimitOf, rustPanelCode } from '@/lib/rust';
import { showsLength } from '@/lib/measure';
import { PanelLog } from '@/components/PanelLog';

const SIDE_NAME: Record<ContainerSide, string> = { LEFT: 'Left side', RIGHT: 'Right side', TOP: 'Roof', REAR: 'Rear end' };
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Depth of a dent in words, saying whether it was measured or only estimated. */
export function depthText(d: DefectItem): string | null {
  if (d.depthMm != null) return `${d.depthMm} mm deep (measured)`;
  return d.depthEstMm != null ? `about ${d.depthEstMm} mm deep (estimate)` : null;
}

/** Every finding on the container, split into rust, dent, hole and scratch, with how each price comes about. */
export function DamageBreakdown({
  inspection,
  rateCard,
  only,
  selectedId,
  onSelect,
  full = false,
}: {
  inspection: InspectionRecord;
  rateCard: RateCard;
  /** Show one class instead of all. */
  only?: string;
  selectedId?: string | null;
  /** Makes the numbers clickable, to show a finding on its photo. */
  onSelect?: (d: DefectItem) => void;
  /** Open the uncharged findings too, for the printed report. */
  full?: boolean;
}) {
  const groups = inspectionGroups(inspection, rateCard).filter((g) => !only || g.id === only);
  const money = (v: number) => formatCurrency(v, rateCard.currency);

  const table = (g: ClassGroup, list: DefectItem[]) => (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-line text-ink-3">
            <th className="py-2 pr-3 font-medium w-10">No.</th>
            <th className="py-2 pr-3 font-medium">Where</th>
            <th className="py-2 pr-3 font-medium">Size</th>
            <th className="py-2 pr-3 font-medium">How bad</th>
            <th className="py-2 pr-3 font-medium">How the price is calculated</th>
            <th className="py-2 pr-3 font-medium text-right">Estimate</th>
            <th className="py-2 font-medium text-right">To charge</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {list.map((d) => {
            const cost = calculateDefectCost(d, rateCard);
            const { billable } = reviewOf(d, rateCard.measure);
            const code = rustPanelCode(d);
            const place = code ? `panel ${code}` : PANEL_NAME[d.panelSection];
            const marker = 'inline-flex min-w-6 h-6 px-1 rounded text-xs font-bold items-center justify-center text-black';
            const depth = depthText(d);
            return (
              <tr key={d.id} className={`align-top ${selectedId === d.id ? 'bg-harbor-50' : ''}`}>
                <td className="py-2 pr-3">
                  {onSelect ? (
                    <button
                      type="button"
                      onClick={() => onSelect(d)}
                      title="Show on the photo"
                      aria-label={`Show ${g.label.toLowerCase()} ${d.markerNumber} on the ${SIDE_NAME[d.side].toLowerCase()} photo`}
                      className={`${marker} hover:outline-2 hover:outline-harbor`}
                      style={{ backgroundColor: classColor(g) }}
                    >
                      {d.markerNumber}
                    </button>
                  ) : (
                    <span className={marker} style={{ backgroundColor: classColor(g) }}>{d.markerNumber}</span>
                  )}
                </td>
                <td className="py-2 pr-3">
                  <span className="font-medium text-ink">{SIDE_NAME[d.side]}</span>
                  {place && <span className="block text-xs text-ink-3">{capital(place)}</span>}
                </td>
                <td className="py-2 pr-3 tabular-nums">
                  {/* A scratch is priced by its length; the area of its box says nothing. */}
                  {d.type === 'SCRATCH' && d.lengthCm != null ? `${d.lengthCm.toFixed(0)} cm long` : `${Math.round(d.areaCm2).toLocaleString('en-US')} cm²`}
                  {d.type === 'SCRATCH' && d.toMetal && <span className="block text-xs text-ink-3">Bare metal</span>}
                  {d.type !== 'SCRATCH' && showsLength(d.type) && d.lengthCm != null && (
                    <span className="block text-xs text-ink-3">{d.lengthCm.toFixed(0)} cm long</span>
                  )}
                  {depth && <span className="block text-xs text-ink-3">{capital(depth)}</span>}
                </td>
                <td className="py-2 pr-3">{capital(SEVERITY_WORD[d.severity])}</td>
                <td className="py-2 pr-3 text-ink-2 tabular-nums">{explainCost(d, rateCard)}</td>
                <td className="py-2 pr-3 text-right text-ink-2 tabular-nums whitespace-nowrap">{money(cost)}</td>
                <td className="py-2 text-right tabular-nums">
                  <span className={`whitespace-nowrap ${billable ? 'font-semibold text-ink' : 'text-ink-3'}`}>{billable ? money(cost) : 'No charge'}</span>
                  <span className="block text-xs text-ink-3">{explainCharge(d, rateCard)}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="space-y-6">
      {groups.map((g) => {
        const charged = g.defects.filter((d) => reviewOf(d, rateCard.measure).billable);
        const rest = g.defects.filter((d) => !charged.includes(d));
        return (
        <section key={g.id} aria-label={`${g.label} findings`} className="border-t-4 pt-3" style={{ borderColor: classColor(g) }}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <h3 className="font-display text-xl font-semibold text-ink">
              {g.label}
              <span className="ml-2 font-sans text-sm font-normal text-ink-2">
                {g.defects.length === 0 ? 'none recorded' : `${g.defects.length} ${g.defects.length === 1 ? 'finding' : 'findings'}, ${g.fresh} new`}
              </span>
            </h3>
            {g.defects.length > 0 && (
              <span className="text-sm text-ink-2 tabular-nums">
                Estimate {money(g.costTotal)}, <strong className="text-harbor">to charge {money(g.charged)}</strong>
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-ink-3 max-w-4xl">
            {classRule(g, rateCard, rustLimitOf(inspection, rateCard))}
            {!g.detected && g.id !== 'other' && ' The AI does not look for this yet, so mark it by hand.'}
            {g.trial && ` ${g.label} detection is a trial: it misses many and marks some that are not there.`}
          </p>

          {g.id === 'rust' && (
            <div className="mt-3">
              <PanelLog inspection={inspection} rateCard={rateCard} />
            </div>
          )}

          {g.defects.length > 0 && (
            <>
              {charged.length > 0 && <div className="mt-3">{table(g, charged)}</div>}
              {rest.length > 0 && (
                <details open={full} className="mt-3">
                  <summary className="cursor-pointer py-1 text-sm font-medium text-ink">
                    {rest.length} not charged <span className="font-normal text-ink-3">(normal wear, or already there before)</span>
                  </summary>
                  {table(g, rest)}
                </details>
              )}
            </>
          )}
        </section>
        );
      })}
    </div>
  );
}
