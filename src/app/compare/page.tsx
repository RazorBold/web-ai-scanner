'use client';

import React, { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Check, FileText, ImageOff } from 'lucide-react';
import { useScanner } from '@/context/ScannerContext';
import { useSession } from '@/lib/auth';
import { ContainerSide, DefectItem, DefectReview, InspectionRecord, SeverityLevel } from '@/types/cdd';
import { priceDefect, formatCurrency, getDefectColor } from '@/lib/iso6346';
import {
  SEVERITY_ORDER,
  SEVERITY_WORD,
  SIDES,
  defaultReview,
  needsConfirming,
  defectLabel,
  measurementPatch,
  reviewOf,
  reviewTotals,
} from '@/lib/damage-review';
import { findPreviousScan, findSimilarNumbers, scanName } from '@/lib/pairing';
import { assessMeasured, showsLength, takesDepth } from '@/lib/measure';
import { ConditionSummary, LockingBarTable } from '@/components/Condition';
import { ContainerTrips } from '@/components/ContainerTrips';
import { RateNote } from '@/components/RateNote';
import { ImageFrame } from '@/components/ImageFrame';
import { DamageOutline, hasOutline } from '@/components/DamageOutline';
import { Box, ContainerMark, Loading, NoScans, Notice, PageHeader, Stat, Tabs, btn, fieldInline, panel, table } from '@/components/ui';

const SIDE_LABEL: Record<ContainerSide, string> = { LEFT: 'Left side', TOP: 'Roof', RIGHT: 'Right side', REAR: 'Rear end' };

/** Two-option switch; the chosen option is filled. */
function Choice({
  value,
  options,
  onChange,
  label,
  disabled = false,
}: {
  value: boolean;
  options: [{ text: string; tone: string }, { text: string; tone: string }];
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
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
            disabled={disabled}
            onClick={() => onChange(v)}
            className={`px-2.5 h-7 rounded text-[13px] whitespace-nowrap transition-colors ${on ? `${options[i].tone} font-semibold` : `text-ink-2 ${disabled ? 'opacity-50' : 'hover:text-ink'}`}`}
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
          const color = selected ? '#2f8bff' : fresh ? '#f26a1b' : '#ffffff';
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
                borderColor: hasOutline(d) ? 'transparent' : color,
                borderStyle: fresh || selected ? 'solid' : 'dashed',
                backgroundColor: selected ? 'rgba(47,139,255,0.25)' : fresh ? 'rgba(242,106,27,0.2)' : 'transparent',
                zIndex: selected ? 2 : 1,
              }}
              className={`absolute rounded-[2px] ${selected ? 'border-[3px]' : 'border-2'} ${onSelect ? 'cursor-pointer' : 'cursor-default'}`}
            >
              <DamageOutline defect={d} color={color} dashed={!fresh && !selected} />
              {mode === 'exit' && (
                <span
                  style={{ backgroundColor: color, color: color === '#ffffff' ? '#16161a' : '#fff' }}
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

const DESCRIPTION =
  'Put two scans of the same container side by side, before and after, then decide for each finding how bad it is, whether it is normal wear, and whether it is charged. The survey report uses your decisions.';

/** The same page without a scan, so everyone can see where each result will show up. */
function EmptyCompare() {
  const { rateCard } = useScanner();
  const [side, setSide] = useState<ContainerSide>('LEFT');
  return (
    <div className="space-y-5">
      <PageHeader title="Entry vs exit" description={DESCRIPTION}>
        <select aria-label="Container" disabled className={fieldInline}><option>No scans yet</option></select>
        <button type="button" disabled className={btn.primary}>
          <FileText className="w-4 h-4" />
          Open survey report
        </button>
      </PageHeader>

      <ContainerTrips inspections={[]} selected="" onOpen={() => {}} />

      <section className={`${panel} grid grid-cols-2 lg:grid-cols-4 divide-x divide-line overflow-hidden`}>
        <div className="p-4"><Stat label="Decided">0 <span className="text-base text-ink-3">of 0</span></Stat></div>
        <div className="p-4"><Stat label="Normal wear">0</Stat></div>
        <div className="p-4"><Stat label="Charged">0</Stat></div>
        <div className="p-4"><Stat label="Amount to charge">{formatCurrency(0, rateCard.currency)}</Stat></div>
      </section>

      <Box
        title={SIDE_LABEL[side]}
        action={<Tabs label="Side" value={side} onChange={setSide} items={SIDES.map((s) => ({ id: s, label: SIDE_LABEL[s] }))} />}
      >
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          {[['Before, at exit', 'No exit scan yet.'], ['After, at entry', 'No entry scan yet.']].map(([heading, text]) => (
            <div key={heading} className="space-y-2 min-w-0">
              <div className="font-semibold">{heading}</div>
              <div className="rounded-md bg-yard border border-dashed border-line-strong aspect-video flex flex-col items-center justify-center gap-2 text-center text-sm text-ink-2 px-6">
                <ImageOff className="w-6 h-6 text-ink-3" aria-hidden="true" />
                {text}
              </div>
            </div>
          ))}
        </div>
      </Box>

      <Box title={`Findings on the ${SIDE_LABEL[side].toLowerCase()}`}>
        <p className="py-2 text-center text-sm text-ink-2">Nothing to compare yet.</p>
      </Box>
    </div>
  );
}

function CompareContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { inspections, loadState, activeInspectionId, setActiveInspectionId, rateCardOf, rateVersionOf, updateDefect } = useScanner();
  const supervisor = Boolean(useSession()?.supervisor);

  // Each scan with the earlier scan of the same container, in either direction (in then out, or out then in).
  // A scan that only serves as the "before" of a later one is not a row of its own.
  const { options, beforeOf } = useMemo(() => {
    const beforeOf = new Map(inspections.map((i) => [i.id, findPreviousScan(i, inspections)]));
    const usedAsBefore = new Set([...beforeOf.values()].map((b) => b?.id));
    return { options: inspections.filter((i) => beforeOf.get(i.id) || !usedAsBefore.has(i.id)), beforeOf };
  }, [inspections]);

  // Follow the container picked elsewhere in the app. A "before" scan opens the later scan that pairs with it.
  const toOption = (id: string | null) => {
    if (!id) return undefined;
    if (options.some((o) => o.id === id)) return id;
    return options.find((o) => beforeOf.get(o.id)?.id === id)?.id;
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
  const before = current ? (beforeOf.get(current.id) ?? null) : null;
  const similar = useMemo(() => (current && !before ? findSimilarNumbers(current, inspections) : []), [current, before, inspections]);
  if (!current) return loadState === 'ready' ? <EmptyCompare /> : <NoScans state={loadState} />;

  const rateCard = rateCardOf(current);
  const totals = reviewTotals(current, rateCard);
  const exitCap = current.captures[side];
  const beforeCap = before?.captures[side];
  const typeDiffers = Boolean(before?.isoCode && current.isoCode && before.isoCode !== current.isoCode);
  const rows = exitCap.defects;
  const locked = current.status === 'Approved';
  const undecidedOnSide = rows.filter((d) => !d.review && !needsConfirming(d)).length;
  // Portal line scans are ~4.5:1; stacked full-width they show the whole box and line up top to bottom.
  const exitRatio = (exitCap.width ?? 16) / (exitCap.height ?? 9);
  const wide = exitRatio > 2.5;
  const photoRatio = wide ? Math.min(exitRatio, 5.5) : 16 / 9;

  const decide = (d: DefectItem, patch: Partial<DefectReview>) => {
    const { tolerated, billable } = reviewOf(d, rateCard.measure);
    updateDefect(current.id, side, d.id, { review: { tolerated, billable, ...patch } });
  };
  const setAge = (d: DefectItem, age: DefectItem['age']) => {
    if (!supervisor) return updateDefect(current.id, side, d.id, { age });
    const { tolerated } = reviewOf(d, rateCard.measure);
    updateDefect(current.id, side, d.id, { age, review: { tolerated, billable: !tolerated && age === 'NEW' } });
  };
  const setTolerated = (d: DefectItem, tolerated: boolean) =>
    // Tolerated wear is not charged; damage that needs repair is charged when it happened on our watch.
    decide(d, { tolerated, billable: !tolerated && d.isNewDamage });
  const setSeverity = (d: DefectItem, severity: SeverityLevel) => {
    const { tolerated, billable } = reviewOf(d, rateCard.measure);
    const label = defectLabel(d.type, severity);
    // Operator hanya membetulkan datanya; keputusannya diulang supervisor
    updateDefect(current.id, side, d.id, { severity, label, ...(supervisor && !needsConfirming(d) && { review: { tolerated, billable } }) });
  };
  const acceptSide = () => {
    for (const d of rows) if (!d.review && !needsConfirming(d)) updateDefect(current.id, side, d.id, { review: defaultReview(d, rateCard.measure) });
  };
  const measure = (d: DefectItem, change: Pick<Partial<DefectItem>, 'areaCm2' | 'areaMeasured' | 'lengthCm' | 'depthMm' | 'toMetal'>) =>
    updateDefect(current.id, side, d.id, measurementPatch(d, change, rateCard));

  const selectFromPhoto = (id: string) => {
    setFocusId(id);
    document.getElementById(`row-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Entry vs exit"
        description={DESCRIPTION}
      >
        <label className="sr-only" htmlFor="pair-select">Container</label>
        <select
          id="pair-select"
          value={current.id}
          onChange={(e) => { setSelectedId(e.target.value); setFocusId(null); }}
          className={fieldInline}
        >
          {options.map((o) => (
            <option key={o.id} value={o.id}>{scanName(o)}, {o.stage}, {o.surveyDate}</option>
          ))}
        </select>
        <Link href={`/reports?id=${current.id}`} className={btn.primary}>
          <FileText className="w-4 h-4" />
          Open survey report
        </Link>
      </PageHeader>

      <ContainerTrips
        inspections={inspections}
        selected={current.id}
        onOpen={(id) => { setSelectedId(id); setFocusId(null); }}
      />

      <section className={`${panel} grid grid-cols-2 lg:grid-cols-[auto_1fr_1fr_1fr_1fr] divide-x divide-line overflow-hidden`}>
        <div className="p-4 col-span-2 lg:col-span-1 flex items-center border-b lg:border-b-0 border-line">
          <ContainerMark id={current.containerId} size="md" />
        </div>
        <div className="p-4"><Stat label="Decided">{totals.decided} <span className="text-base text-ink-3">of {totals.total}</span></Stat></div>
        <div className="p-4"><Stat label="Normal wear">{totals.tolerated}</Stat></div>
        <div className="p-4"><Stat label="Charged" tone={totals.billableCount > 0 ? 'text-signal-700' : undefined}>{totals.billableCount}</Stat></div>
        <div className="p-4">
          <Stat label="Amount to charge" tone="text-harbor" note={<RateNote version={rateVersionOf(current)} />}>{formatCurrency(totals.billableCost, rateCard.currency)}</Stat>
        </div>
      </section>

      {before && <ConditionSummary before={before} after={current} />}
      {before && !typeDiffers && (
        <p className="text-sm text-ink-2">
          Both scans have container number <b className="text-ink">{current.containerId}</b>. Compare the number in the rear photos before you decide who pays.
        </p>
      )}
      {typeDiffers && (
        <Notice>
          The container type differs: {before?.isoCode} before, {current.isoCode} now. One of the two may be read wrong or belong to another container. Check the rear photos.
        </Notice>
      )}
      {!before && (
        <Notice>
          {current.containerId
            ? <>No earlier entry or exit scan of {current.containerId} to compare with, so new damage cannot be told from old.</>
            : <>The camera could not read the container number. Fill it in on Gate inspection, then the earlier scan is found by itself.</>}
          {similar.length > 0 && <> A very similar number is on file: <b>{similar.join(', ')}</b>. Check the photos in case one was read wrong.</>}
        </Notice>
      )}

      <Box
        title={SIDE_LABEL[side]}
        action={
          <Tabs
            label="Side"
            value={side}
            onChange={(s) => { setSide(s); setFocusId(null); }}
            items={SIDES.map((s) => ({ id: s, label: SIDE_LABEL[s], count: current.captures[s].defects.filter((d) => !d.review).length }))}
          />
        }
      >
        <div className={`grid grid-cols-1 gap-5 ${wide ? '' : 'xl:grid-cols-2'}`}>
          {before && beforeCap?.imageUrl ? (
            <Photo
              capture={beforeCap}
              defects={beforeCap.defects}
              heading={`Before, ${before.stage.toLowerCase()}`}
              sub={`${before.gateName}, ${before.surveyDate}`}
              mode="entry"
              maxRatio={photoRatio}
            />
          ) : (
            <div className="space-y-2 min-w-0">
              <div className="font-semibold">Before</div>
              <div className="rounded-md bg-yard border border-dashed border-line-strong aspect-video flex flex-col items-center justify-center gap-2 text-center text-sm text-ink-2 px-6">
                <ImageOff className="w-6 h-6 text-ink-3" aria-hidden="true" />
                {before ? 'This side was not photographed in the earlier scan.' : 'No earlier scan of this container yet.'}
              </div>
            </div>
          )}
          <Photo
            capture={exitCap}
            defects={rows}
            heading={`${before ? 'After' : 'Now'}, ${current.stage.toLowerCase()}`}
            sub={`${current.gateName}, ${current.surveyDate}`}
            mode="exit"
            maxRatio={photoRatio}
            selectedId={focusId}
            onSelect={selectFromPhoto}
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-ink-2">
          <span className="inline-flex items-center gap-2"><span className="w-4 h-3 border-2 border-signal bg-signal/20 rounded-[2px]" />New since the earlier scan</span>
          <span className="inline-flex items-center gap-2"><span className="w-4 h-3 border-2 border-dashed border-ink-3 rounded-[2px]" />{before ? 'Already there before' : 'Not compared yet'}</span>
          <span className="inline-flex items-center gap-2"><span className="w-4 h-3 border-[3px] border-mark bg-mark/20 rounded-[2px]" />Selected</span>
          <span className="text-ink-3">Click a box to jump to its row.</span>
        </div>
        {side === 'REAR' && before && (
          <div className="mt-4"><LockingBarTable before={before} after={current} /></div>
        )}
      </Box>

      <Box
        title={`Findings on the ${SIDE_LABEL[side].toLowerCase()}`}
        bodyClassName="p-0"
        action={
          locked ? (
            <span className="text-sm font-medium text-ok">Approved and locked</span>
          ) : undecidedOnSide > 0 && !supervisor ? (
            <span className="text-sm text-ink-2">A supervisor decides what is charged</span>
          ) : undecidedOnSide > 0 ? (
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
          <fieldset disabled={locked} className="overflow-x-auto min-w-0">
            <table className={table.base}>
              <thead className={table.head}>
                <tr>
                  <th className="w-12">No.</th>
                  <th>Finding</th>
                  <th>Since</th>
                  <th>Size</th>
                  <th>How bad</th>
                  <th>Normal wear?</th>
                  <th>Charge</th>
                  <th className="text-right">Estimate</th>
                  <th>Decision</th>
                </tr>
              </thead>
              <tbody className={table.body}>
                {rows.map((d) => {
                  const r = reviewOf(d, rateCard.measure);
                  const { cost, how } = priceDefect(d, rateCard);
                  const measured = assessMeasured(d, rateCard.measure);
                  const focused = d.id === focusId;
                  return (
                    <tr
                      key={d.id}
                      id={`row-${d.id}`}
                      onClick={() => setFocusId(d.id)}
                      className={`${focused ? 'bg-harbor-50' : ''}`}
                    >
                      <td>
                        <span
                          className="inline-flex w-7 h-6 rounded text-xs font-bold items-center justify-center text-white"
                          style={{ backgroundColor: getDefectColor(d.type, d.severity).stroke }}
                        >
                          {d.markerNumber}
                        </span>
                      </td>
                      <td className="font-medium whitespace-nowrap">{d.label}</td>
                      <td className="whitespace-nowrap">
                        <select
                          aria-label={`Is finding ${d.markerNumber} new`}
                          value={d.ageUnknown ? '' : d.isNewDamage ? 'NEW' : 'EXISTING'}
                          onChange={(e) => setAge(d, e.target.value as DefectItem['age'])}
                          className={`${fieldInline} h-8 ${d.isNewDamage ? 'font-semibold text-signal-700' : ''}`}
                        >
                          {d.ageUnknown && <option value="" disabled>Not compared</option>}
                          <option value="NEW">New</option>
                          <option value="EXISTING">Already there</option>
                        </select>
                      </td>
                      <td className="whitespace-nowrap">
                        <div className="tabular-nums text-ink-2">{d.areaCm2.toFixed(1)} cm² {d.areaMeasured ? 'measured' : 'estimated'}{takesDepth(d.type) && d.lengthCm != null ? `, ${Math.round(d.lengthCm)} cm wide` : ''}</div>
                        {d.type !== 'SCRATCH' && d.type !== 'SEAL_ANOMALY' && (
                          <span className="relative mt-1 mr-2 inline-block">
                            <input
                              type="number"
                              min={0}
                              max={1000000}
                              placeholder="Area"
                              aria-label={`Measured area of finding ${d.markerNumber}, cm²`}
                              value={d.areaMeasured ? d.areaCm2 : ''}
                              onChange={(e) =>
                                measure(
                                  d,
                                  e.target.value === ''
                                    ? { areaCm2: d.estimatedAreaCm2 ?? d.areaCm2, areaMeasured: false }
                                    : { areaCm2: Math.min(1000000, Math.max(0, Number(e.target.value))), areaMeasured: true },
                                )
                              }
                              className={`${fieldInline} h-8 w-28 pr-10`}
                            />
                            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-ink-3">cm²</span>
                          </span>
                        )}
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
                          <div className="mt-1 inline-flex items-center gap-2">
                            <span className="relative inline-block">
                              <input
                                type="number"
                                min={0}
                                placeholder="Depth"
                                aria-label={`Depth of finding ${d.markerNumber}, mm`}
                                value={d.depthMm ?? ''}
                                onChange={(e) => measure(d, { depthMm: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })}
                                className={`${fieldInline} h-8 w-24 pr-9`}
                              />
                              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-ink-3">mm</span>
                            </span>
                          </div>
                        )}
                      </td>
                      <td>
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
                      <td>
                        <Choice
                          label={`Is finding ${d.markerNumber} normal wear`}
                          value={r.tolerated}
                          disabled={!supervisor}
                          onChange={(v) => setTolerated(d, v)}
                          options={[
                            { text: 'Tolerated', tone: 'bg-ok-50 text-ok' },
                            { text: 'Needs repair', tone: 'bg-signal-50 text-signal-700' },
                          ]}
                        />
                      </td>
                      <td>
                        <Choice
                          label={`Charge for finding ${d.markerNumber}`}
                          value={supervisor || r.billable ? r.billable : !r.decided}
                          disabled={!supervisor && r.decided && r.billable}
                          onChange={(v) =>
                            supervisor
                              ? decide(d, v ? { billable: true, tolerated: false } : { billable: false })
                              : v
                                ? updateDefect(current.id, side, d.id, { review: undefined })
                                : decide(d, { billable: false })
                          }
                          options={[
                            supervisor || (r.decided && r.billable)
                              ? { text: 'Charge', tone: 'bg-brand text-white' }
                              : { text: 'Supervisor decides', tone: 'bg-yard text-ink' },
                            { text: 'No charge', tone: 'bg-yard text-ink' },
                          ]}
                        />
                      </td>
                      <td className="text-right tabular-nums whitespace-nowrap">
                        <span className={r.billable ? 'font-semibold text-ink' : 'text-ink-3 line-through'}>{formatCurrency(cost, rateCard.currency)}</span>
                        <span className="block text-xs text-ink-3">
                          {how}
                        </span>
                      </td>
                      <td className="whitespace-nowrap">
                        {r.decided ? (
                          <span className="inline-flex items-center gap-1 text-ok font-medium"><Check className="w-4 h-4" />Decided</span>
                        ) : needsConfirming(d) ? (
                          <>
                            <span className="block font-medium text-signal-700">Possible hole, not charged yet</span>
                            {supervisor ? (
                              <button type="button" onClick={() => decide(d, { tolerated: false, billable: true })} className={`${btn.secondary} mt-1 h-8`}>
                                Confirm hole
                              </button>
                            ) : (
                              <span className="text-xs text-ink-3">A supervisor confirms it</span>
                            )}
                          </>
                        ) : (
                          <span className="text-ink-3">Suggested</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </fieldset>
        )}
      </Box>
    </div>
  );
}

export default function ComparePage() {
  return (
    <Suspense fallback={<Loading label="Loading the comparison" />}>
      <CompareContent />
    </Suspense>
  );
}
