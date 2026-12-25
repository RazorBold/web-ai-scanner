'use client';

import React, { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Check, FileText } from 'lucide-react';
import { useScanner } from '@/context/ScannerContext';
import { ContainerSide, DefectItem, DefectReview, InspectionRecord, SeverityLevel } from '@/types/cdd';
import { calculateDefectCost, formatCurrency, getDefectColor } from '@/lib/iso6346';
import {
  SEVERITY_ORDER,
  SEVERITY_WORD,
  SIDES,
  defaultReview,
  defectLabel,
  findEntryScan,
  measurementPatch,
  reviewOf,
  reviewTotals,
} from '@/lib/damage-review';
import { assessMeasured, showsLength, takesDepth } from '@/lib/measure';
import { depthText } from '@/components/DamageBreakdown';
import { explainCost, groupByClass } from '@/lib/damage-class';
import { rustPanelCode } from '@/lib/rust';
import { ImageFrame } from '@/components/ImageFrame';
import { Box, ContainerMark, PageHeader, btn, fieldInline, panel } from '@/components/ui';

const SIDE_LABEL: Record<ContainerSide, string> = { LEFT: 'Left side', TOP: 'Roof', RIGHT: 'Right side', REAR: 'Rear end' };

/** Two-option switch; the chosen option is filled. */
function Choice({
  value,
  options,
  onChange,
  label,
}: {
  value: boolean;
  options: [{ text: string; tone: string }, { text: string; tone: string }];
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border border-line-strong p-0.5 bg-paper">
      {([true, false] as const).map((v, i) => {
        const on = value === v;
        return (
          <button
            key={String(v)}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(v)}
            className={`px-2.5 h-7 rounded text-[13px] whitespace-nowrap transition-colors ${on ? `${options[i].tone} font-semibold` : 'text-ink-2 hover:text-ink'}`}
          >
            {options[i].text}
          </button>
        );
      })}
    </div>
  );
}

function Photo({
  capture,
  defects,
  heading,
  sub,
  mode,
  maxRatio,
  selectedId,
  onSelect,
}: {
  capture: InspectionRecord['captures'][ContainerSide];
  defects: DefectItem[];
  heading: string;
  sub: string;
  mode: 'entry' | 'exit';
  maxRatio: number;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
}) {
  return (
    <figure className="space-y-2 min-w-0">
      <figcaption className="flex items-baseline justify-between gap-3">
        <span className="font-semibold">{heading}</span>
        <span className="text-sm text-ink-3 truncate">{sub}</span>
      </figcaption>
      <ImageFrame src={capture.imageUrl} alt={heading} width={capture.width} height={capture.height} maxRatio={maxRatio}>
        {defects.map((d) => {
          const selected = d.id === selectedId;
          const fresh = mode === 'exit' && d.isNewDamage;
          const color = selected ? '#1e5aa8' : fresh ? '#f26a1b' : '#ffffff';
          return (
            <button
              key={d.id}
              type="button"
              disabled={!onSelect}
              onClick={() => onSelect?.(d.id)}
              aria-label={`Finding ${d.markerNumber}, ${d.label}`}
              style={{
                left: `${d.bbox.x}%`,
                top: `${d.bbox.y}%`,
                width: `${d.bbox.w}%`,
                height: `${d.bbox.h}%`,
                borderColor: color,
                borderStyle: fresh || selected ? 'solid' : 'dashed',
                backgroundColor: selected ? 'rgba(30,90,168,0.25)' : fresh ? 'rgba(242,106,27,0.2)' : 'transparent',
                zIndex: selected ? 2 : 1,
              }}
              className={`absolute rounded-[2px] ${selected ? 'border-[3px]' : 'border-2'} ${onSelect ? 'cursor-pointer' : 'cursor-default'}`}
            >
              {mode === 'exit' && (
                <span
                  style={{ backgroundColor: color, color: color === '#ffffff' ? '#0e2240' : '#fff' }}
                  className="absolute -top-[20px] -left-[2px] min-w-5 h-[18px] px-1 rounded-t-[3px] text-[11px] font-bold flex items-center justify-center"
                >
                  {d.markerNumber}
                </span>
              )}
            </button>
          );
        })}
      </ImageFrame>
    </figure>
  );
}

function CompareContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { inspections, activeInspectionId, setActiveInspectionId, rateCard, updateDefect } = useScanner();

  // A scan that another scan points back to is the entry half of a pair, not a row of its own.
  const options = useMemo(() => {
    const entryIds = new Set(inspections.map((i) => i.previousInspectionId).filter(Boolean));
    return inspections.filter((i) => !entryIds.has(i.id));
  }, [inspections]);

  // Follow the container picked elsewhere in the app. An entry scan opens the exit scan that pairs with it.
  const toOption = (id: string | null) => {
    if (!id) return undefined;
    if (options.some((o) => o.id === id)) return id;
    return options.find((o) => o.previousInspectionId === id)?.id;
  };
  const urlId = searchParams.get('id');
  const selectedId = toOption(urlId) ?? toOption(activeInspectionId) ?? options[0]?.id;
  const setSelectedId = (id: string) => {
    setActiveInspectionId(id);
    router.replace(`/compare?id=${id}`, { scroll: false });
  };
  const [side, setSide] = useState<ContainerSide>('LEFT');
  const [focusId, setFocusId] = useState<string | null>(null);

  const current = options.find((o) => o.id === selectedId) ?? options[0];
  const entry = useMemo(() => (current ? findEntryScan(current, inspections) : null), [current, inspections]);
  if (!current) return <p className="text-ink-2">No scans to compare yet.</p>;

  const totals = reviewTotals(current, rateCard);
  const exitCap = current.captures[side];
  const entryCap = entry ? entry.captures[side] : exitCap;
  const entryDefects = entry ? entryCap.defects : exitCap.defects.filter((d) => !d.isNewDamage);
  const rows = groupByClass(exitCap.defects, rateCard).flatMap((g) => g.defects);
  const undecidedOnSide = rows.filter((d) => !d.review).length;
  // Portal line scans are ~4.5:1; stacked full-width they show the whole box and line up top to bottom.
  const exitRatio = (exitCap.width ?? 16) / (exitCap.height ?? 9);
  const wide = exitRatio > 2.5;
  const photoRatio = wide ? Math.min(exitRatio, 5.5) : 16 / 9;

  const decide = (d: DefectItem, patch: Partial<DefectReview>) => {
    const { tolerated, billable } = reviewOf(d, rateCard.measure);
    updateDefect(current.id, side, d.id, { review: { tolerated, billable, ...patch } });
  };
  const setTolerated = (d: DefectItem, tolerated: boolean) =>
    // Tolerated wear is not charged; damage that needs repair is charged when it happened on our watch.
    decide(d, { tolerated, billable: !tolerated && d.isNewDamage });
  const setSeverity = (d: DefectItem, severity: SeverityLevel) => {
    const { tolerated, billable } = reviewOf(d, rateCard.measure);
    updateDefect(current.id, side, d.id, { severity, label: defectLabel(d.type, severity), review: { tolerated, billable } });
  };
  const acceptSide = () => {
    for (const d of rows) if (!d.review) updateDefect(current.id, side, d.id, { review: defaultReview(d, rateCard.measure) });
  };
  const measure = (d: DefectItem, change: Pick<Partial<DefectItem>, 'lengthCm' | 'depthMm' | 'toMetal'>) =>
    updateDefect(current.id, side, d.id, measurementPatch(d, change, rateCard.measure));

  const selectFromPhoto = (id: string) => {
    setFocusId(id);
    document.getElementById(`row-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Entry vs exit"
        description="Put a container's entry and exit photos side by side, then decide for each finding how bad it is, whether it is normal wear, and whether it is charged. The survey report uses your decisions."
      >
        <label className="sr-only" htmlFor="pair-select">Container</label>
        <select
          id="pair-select"
          value={current.id}
          onChange={(e) => { setSelectedId(e.target.value); setFocusId(null); }}
          className={fieldInline}
        >
          {options.map((o) => (
            <option key={o.id} value={o.id}>{o.containerId}, {o.stage}</option>
          ))}
        </select>
        <Link href={`/reports?id=${current.id}`} className={btn.primary}>
          <FileText className="w-4 h-4" />
          Open survey report
        </Link>
      </PageHeader>

      <section className={`${panel} grid grid-cols-2 lg:grid-cols-[auto_1fr_1fr_1fr_1fr] divide-x divide-line overflow-hidden`}>
        <div className="p-4 col-span-2 lg:col-span-1 flex items-center border-b lg:border-b-0 border-line">
          <ContainerMark id={current.containerId} size="md" />
        </div>
        <div className="p-4">
          <div className="text-sm text-ink-3">Decided</div>
          <div className="font-display text-2xl font-semibold">{totals.decided} <span className="text-base text-ink-3">of {totals.total}</span></div>
        </div>
        <div className="p-4">
          <div className="text-sm text-ink-3">Normal wear</div>
          <div className="font-display text-2xl font-semibold">{totals.tolerated}</div>
        </div>
        <div className="p-4">
          <div className="text-sm text-ink-3">Charged</div>
          <div className="font-display text-2xl font-semibold text-signal-700">{totals.billableCount}</div>
        </div>
        <div className="p-4">
          <div className="text-sm text-ink-3">Amount to charge</div>
          <div className="font-display text-2xl font-semibold text-harbor">{formatCurrency(totals.billableCost, rateCard.currency)}</div>
        </div>
      </section>

      <Box
        title={SIDE_LABEL[side]}
        action={
          <div role="tablist" aria-label="Side" className="inline-flex rounded-md border border-line p-0.5 bg-paper">
            {SIDES.map((s) => {
              const open = current.captures[s].defects.filter((d) => !d.review).length;
              return (
                <button
                  key={s}
                  type="button"
                  role="tab"
                  aria-selected={side === s}
                  onClick={() => { setSide(s); setFocusId(null); }}
                  className={`px-3 h-7 rounded text-sm inline-flex items-center gap-1.5 ${side === s ? 'bg-harbor text-white font-semibold' : 'text-ink-2 hover:text-ink'}`}
                >
                  {SIDE_LABEL[s]}
                  {open > 0 && (
                    <span className={`min-w-5 h-5 px-1 rounded-full text-[11px] font-bold flex items-center justify-center ${side === s ? 'bg-paper text-harbor' : 'bg-signal-50 text-signal-700'}`}>
                      {open}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        }
      >
        <div className={`grid grid-cols-1 gap-5 ${wide ? '' : 'xl:grid-cols-2'}`}>
          <Photo
            capture={entryCap}
            defects={entryDefects}
            heading="At entry"
            sub={entry ? `${entry.gateName}, ${entry.surveyDate}` : 'No entry scan on file yet, showing the same photo'}
            mode="entry"
            maxRatio={photoRatio}
          />
          <Photo
            capture={exitCap}
            defects={rows}
            heading={current.stage === 'At Exit' ? 'At exit' : `Now, ${current.stage.toLowerCase()}`}
            sub={`${current.gateName}, ${current.surveyDate}`}
            mode="exit"
            maxRatio={photoRatio}
            selectedId={focusId}
            onSelect={selectFromPhoto}
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-ink-2">
          <span className="inline-flex items-center gap-2"><span className="w-4 h-3 border-2 border-signal bg-signal/20 rounded-[2px]" />New since entry</span>
          <span className="inline-flex items-center gap-2"><span className="w-4 h-3 border-2 border-dashed border-ink-3 rounded-[2px]" />Already there at entry</span>
          <span className="inline-flex items-center gap-2"><span className="w-4 h-3 border-[3px] border-harbor bg-harbor/20 rounded-[2px]" />Selected</span>
          <span className="text-ink-3">Click a box to jump to its row.</span>
        </div>
      </Box>

      <Box
        title={`Findings on the ${SIDE_LABEL[side].toLowerCase()}`}
        bodyClassName="p-0"
        action={
          undecidedOnSide > 0 ? (
            <button type="button" onClick={acceptSide} className={btn.secondary}>
              <Check className="w-4 h-4" />
              Accept suggestions for {undecidedOnSide}
            </button>
          ) : rows.length > 0 ? (
            <span className="text-sm font-medium text-ok">All decided</span>
          ) : null
        }
      >
        {rows.length === 0 ? (
          <p className="p-6 text-center text-ink-2">No damage found on this side.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-ink-3 border-b border-line">
                  <th className="py-2.5 pl-4 pr-3 font-medium w-12">No.</th>
                  <th className="py-2.5 px-3 font-medium">Rust panel</th>
                  <th className="py-2.5 px-3 font-medium">Finding</th>
                  <th className="py-2.5 px-3 font-medium">Since</th>
                  <th className="py-2.5 px-3 font-medium">Size</th>
                  <th className="py-2.5 px-3 font-medium">How bad</th>
                  <th className="py-2.5 px-3 font-medium">Normal wear?</th>
                  <th className="py-2.5 px-3 font-medium">Charge</th>
                  <th className="py-2.5 px-3 font-medium text-right">Estimate</th>
                  <th className="py-2.5 pl-3 pr-4 font-medium">Decision</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((d) => {
                  const r = reviewOf(d, rateCard.measure);
                  const cost = calculateDefectCost(d, rateCard);
                  const measured = assessMeasured(d, rateCard.measure);
                  const focused = d.id === focusId;
                  return (
                    <tr
                      key={d.id}
                      id={`row-${d.id}`}
                      onClick={() => setFocusId(d.id)}
                      className={`${focused ? 'bg-harbor-50' : 'hover:bg-yard/70'} transition-colors`}
                    >
                      <td className="py-2.5 pl-4 pr-3">
                        <span
                          className="inline-flex w-7 h-6 rounded text-xs font-bold items-center justify-center text-ink"
                          style={{ backgroundColor: getDefectColor(d.type).stroke }}
                        >
                          {d.markerNumber}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-semibold">{rustPanelCode(d)}</td>
                      <td className="py-2.5 px-3 font-medium whitespace-nowrap">{d.label}</td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {d.isNewDamage ? <span className="font-semibold text-signal-700">New</span> : <span className="text-ink-3">Before entry</span>}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="tabular-nums text-ink-2">{d.areaCm2.toFixed(1)} cm²{takesDepth(d.type) && d.lengthCm != null ? `, ${Math.round(d.lengthCm)} cm wide` : ''}</div>
                        {d.depthMm == null && depthText(d) && <div className="text-xs text-ink-3">{depthText(d)}</div>}
                        {showsLength(d.type) && (
                          <div className="mt-1 flex items-center gap-2">
                            <span className="relative inline-block">
                              <input
                                type="number"
                                min={0}
                                step={0.5}
                                aria-label={`Length of finding ${d.markerNumber}, cm`}
                                value={d.lengthCm ?? ''}
                                onChange={(e) => measure(d, { lengthCm: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })}
                                className={`${fieldInline} h-8 w-20 pr-8`}
                              />
                              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-ink-3">cm</span>
                            </span>
                            {d.type === 'SCRATCH' && (
                              <label className="inline-flex items-center gap-1.5 text-xs text-ink-2 cursor-pointer">
                                <input type="checkbox" checked={Boolean(d.toMetal)} onChange={(e) => measure(d, { toMetal: e.target.checked })} className="w-3.5 h-3.5 accent-harbor" />
                                Bare metal
                              </label>
                            )}
                          </div>
                        )}
                        {takesDepth(d.type) && (
                          <div className="mt-1 flex items-center gap-2">
                            <span className="relative inline-block">
                              <input
                                type="number"
                                min={0}
                                placeholder="Gauge"
                                aria-label={`Depth of finding ${d.markerNumber}, mm`}
                                value={d.depthMm ?? ''}
                                onChange={(e) => measure(d, { depthMm: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })}
                                className={`${fieldInline} h-8 w-28 pr-9`}
                              />
                              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-ink-3">mm</span>
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          aria-label={`How bad is finding ${d.markerNumber}`}
                          value={d.severity}
                          onChange={(e) => setSeverity(d, e.target.value as SeverityLevel)}
                          disabled={Boolean(measured)}
                          title={measured ? `Set by the ${measured.basis}` : undefined}
                          className={`${fieldInline} h-8 disabled:bg-yard disabled:text-ink-2`}
                        >
                          {SEVERITY_ORDER.map((s) => (
                            <option key={s} value={s}>{SEVERITY_WORD[s][0].toUpperCase() + SEVERITY_WORD[s].slice(1)}</option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 px-3">
                        <Choice
                          label={`Is finding ${d.markerNumber} normal wear`}
                          value={r.tolerated}
                          onChange={(v) => setTolerated(d, v)}
                          options={[
                            { text: 'Tolerated', tone: 'bg-ok-50 text-ok' },
                            { text: 'Needs repair', tone: 'bg-signal-50 text-signal-700' },
                          ]}
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <Choice
                          label={`Charge for finding ${d.markerNumber}`}
                          value={r.billable}
                          onChange={(v) => decide(d, { billable: v })}
                          options={[
                            { text: 'Charge', tone: 'bg-harbor text-white' },
                            { text: 'No charge', tone: 'bg-yard text-ink' },
                          ]}
                        />
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                        <span className={r.billable ? 'font-semibold text-ink' : 'text-ink-3 line-through'}>{formatCurrency(cost, rateCard.currency)}</span>
                        <span className="block text-xs text-ink-3">
                          {explainCost(d, rateCard)}
                        </span>
                      </td>
                      <td className="py-2.5 pl-3 pr-4 whitespace-nowrap">
                        {r.decided ? (
                          <span className="inline-flex items-center gap-1 text-ok font-medium"><Check className="w-4 h-4" />Decided</span>
                        ) : (
                          <span className="text-ink-3">Suggested</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Box>
    </div>
  );
}

export default function ComparePage() {
  return (
    <Suspense fallback={<p className="p-6 text-ink-3">Loading…</p>}>
      <CompareContent />
    </Suspense>
  );
}
