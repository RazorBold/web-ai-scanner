'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Check, ChevronRight, Circle, Plus, Undo2, X } from 'lucide-react';
import { useScanner } from '@/context/ScannerContext';
import type { CameraCapture, ContainerSide, DefectItem, DefectType, InspectionRecord, RateCard, SeverityLevel } from '@/types/cdd';
import { useSession } from '@/lib/auth';
import { calculateDefectCost, formatCurrency, getDefectColor } from '@/lib/iso6346';
import { HEAT_INTENSITY, MARKABLE_TYPES, SEVERITY_ORDER, SEVERITY_WORD, SIDES, defectLabel, measurementPatch, reviewOf, typeWord } from '@/lib/damage-review';
import { DAMAGE_CLASSES, classColor, classOf, explainCharge, explainCost, inspectionGroups } from '@/lib/damage-class';
import { type FinalCheck, UNSURE, isManual, overlapsOf, sideProgress, spotAt } from '@/lib/final-check';
import { dentSeverity, gradeDent } from '@/lib/dent';
import { showsLength, takesDepth } from '@/lib/measure';
import { canCorrect, findPreviousScan } from '@/lib/pairing';
import { PANEL_NAME, boxSizeCm, hasPanels, panelCode, panelOf, rustSpots } from '@/lib/rust';
import { depthText } from '@/components/DamageBreakdown';
import { DamageFilter, type ShownDamage, onlyShown } from '@/components/DamageFilter';
import { CloseUp, ReviewPhoto } from '@/components/ReviewPhoto';
import { ContainerMark, NoScans, Notice, StatusTag, btn, fieldInline, panel } from '@/components/ui';

const SIDE_LABEL: Record<ContainerSide, string> = { LEFT: 'Left side', TOP: 'Roof', RIGHT: 'Right side', REAR: 'Rear end' };
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const big = 'h-11 text-[15px]';

/**
 * Size, severity and name of a finding after its box or type changed. A length that was already measured (was)
 * grows or shrinks with the box, so a slanted or curved scratch does not fall back to the side of its box.
 */
function regrade(d: DefectItem, capture: CameraCapture, iso: string, card: RateCard, was?: DefectItem, typedCm?: number): DefectItem {
  const size = boxSizeCm(d.bbox, capture, iso);
  const next: DefectItem = {
    ...d,
    areaCm2: size.areaCm2,
    lengthCm: size.lengthCm,
    panelSection: panelOf(d.bbox, capture.rustScan),
    hotspot: { ...d.hotspot, cx: d.bbox.x + d.bbox.w / 2, cy: d.bbox.y + d.bbox.h / 2 },
  };
  if (d.type === 'DENT' && d.depthRelief !== undefined) return gradeDent({ ...next, areaCm2: d.areaCm2 }, size, card.areaLimits);
  if (showsLength(d.type)) {
    const old = was?.lengthCm ? was.lengthCm / (boxSizeCm(was.bbox, capture, iso).lengthCm || 1) : 1;
    const lengthCm = typedCm ?? Math.round(size.lengthCm * old * 10) / 10;
    return { ...next, line: undefined, ...measurementPatch(next, { lengthCm }, card) };
  }
  return next;
}

function retype(d: DefectItem, type: DefectType, capture: CameraCapture, iso: string, card: RateCard): DefectItem {
  const severity: SeverityLevel = type === 'HOLE' ? 'MAJOR' : type === 'DENT' ? dentSeverity(d.areaCm2 || boxSizeCm(d.bbox, capture, iso).areaCm2, card.areaLimits) : 'MINOR';
  return regrade(
    { ...d, type, severity, label: defectLabel(type, severity), review: undefined, depthMm: undefined, depthEstMm: undefined, depthRelief: undefined, toMetal: undefined },
    capture, iso, card,
  );
}

/** The part of a finding that a new type changes. */
const typePatch = ({ type, severity, label, depthMm, depthEstMm, depthRelief, toMetal }: DefectItem): Partial<DefectItem> =>
  ({ type, severity, label, depthMm, depthEstMm, depthRelief, toMetal });

type Mode = { kind: 'judge' } | { kind: 'saving' } | { kind: 'change' } | { kind: 'draw'; type: DefectType } | { kind: 'rust' };
const JUDGE: Mode = { kind: 'judge' };

export default function FinalCheckPage() {
  const { activeInspection, inspections, loadState } = useScanner();
  if (inspections.length === 0) return <NoScans state={loadState} />;
  return <Review key={activeInspection.id} insp={activeInspection} hasEarlier={findPreviousScan(activeInspection, inspections) !== null} />;
}

function Review({ insp, hasEarlier }: { insp: InspectionRecord; hasEarlier: boolean }) {
  const router = useRouter();
  const session = useSession();
  const { rateCardOf, checkOf, updateCheck, checkSaveFailed, updateDefect, addDefect, deleteDefect, correctRust, restoreInspection, flushRemoved, updateInspectionStatus } = useScanner();
  const rateCard = rateCardOf(insp);
  const rules = rateCard.measure;
  const check = checkOf(insp.id);
  const progress = Object.fromEntries(SIDES.map((s) => [s, sideProgress(insp, s, check, rules)])) as Record<ContainerSide, ReturnType<typeof sideProgress>>;
  const money = (v: number) => formatCurrency(v, rateCard.currency);

  const [step, setStep] = useState<ContainerSide | 'finish'>(() => SIDES.find((s) => !progress[s].done) ?? 'finish');
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>(JUDGE);
  const [shown, setShown] = useState<ShownDamage>([]);
  // A box being fitted; it is saved as one change when the operator says it is right.
  const [fitted, setFitted] = useState<{ id: string; bbox: DefectItem['bbox']; lengthCm?: number } | null>(null);
  const [past, setPast] = useState<{ what: string; insp: InspectionRecord; check: FinalCheck; step: ContainerSide | 'finish' }[]>([]);

  const approved = insp.status === 'Approved';
  const locked = approved || !canCorrect(insp, session);
  const side = step === 'finish' ? 'LEFT' : step;
  const stored = insp.captures[side];
  const capture: CameraCapture = !fitted ? stored : {
    ...stored,
    defects: stored.defects.map((d) => (d.id === fitted.id ? regrade({ ...d, bbox: fitted.bbox }, stored, insp.isoCode, rateCard, d, fitted.lengthCm) : d)),
  };
  const here = progress[side];
  const isOpen = (d: DefectItem) => !check.checked.includes(d.id);
  const selected = capture.defects.find((d) => d.id === pickedId) ?? here.main.find(isOpen);
  const smallOpen = here.small.filter(isOpen);

  /** Remembers the state before a change, so one press brings it back. */
  const remember = (what: string) => setPast((p) => [...p.slice(-29), { what, insp, check, step }]);
  const undo = () => {
    const last = past[past.length - 1];
    if (!last) return;
    restoreInspection(last.insp, last.check);
    setStep(last.step);
    setPickedId(null);
    setFitted(null);
    setMode(JUDGE);
    setPast(past.slice(0, -1));
  };

  const go = (to: ContainerSide | 'finish') => {
    setStep(to);
    setPickedId(null);
    setFitted(null);
    setMode(JUDGE);
  };
  const markChecked = (ids: string[]) => updateCheck(insp.id, (c) => ({ ...c, checked: [...new Set([...c.checked, ...ids])] }));

  const confirm = async (d: DefectItem) => {
    remember(`${typeWord(d.type)} ${d.markerNumber} confirmed`);
    setPickedId(null);
    if (fitted?.id === d.id) {
      // The database never moves a box, so the fitted one takes the place of the old one.
      setMode({ kind: 'saving' });
      const id = await addDefect(insp.id, side, { ...d, areaMeasured: false, age: d.ageUnknown ? undefined : d.isNewDamage ? 'NEW' : 'EXISTING' });
      setFitted(null);
      if (id) {
        deleteDefect(insp.id, side, d.id);
        markChecked([id]);
      }
    } else markChecked([d.id]);
    setMode(JUDGE);
  };
  const reject = (d: DefectItem) => {
    remember(`${typeWord(d.type)} ${d.markerNumber} removed`);
    updateCheck(insp.id, (c) => ({ ...c, checked: c.checked.filter((id) => id !== d.id), removed: isManual(d) ? c.removed : [...c.removed, d.id] }));
    deleteDefect(insp.id, side, d.id);
    setPickedId(null);
    setFitted(null);
    setMode(JUDGE);
  };
  const change = (d: DefectItem, next: Partial<DefectItem>, what = 'changed') => {
    remember(`${typeWord(d.type)} ${d.markerNumber} ${what}`);
    updateDefect(insp.id, side, d.id, next);
    setPickedId(d.id);
  };

  const add = async (type: DefectType, shape: [number, number][]) => {
    const xs = shape.map((p) => p[0]);
    const ys = shape.map((p) => p[1]);
    const bbox = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    const blank: DefectItem = {
      id: 'new', // number and id come from the database
      markerNumber: 0,
      type,
      label: '',
      severity: 'MINOR',
      side,
      panelSection: 1,
      areaCm2: 0,
      confidence: 1,
      isNewDamage: hasEarlier,
      bbox,
      hotspot: { cx: 0, cy: 0, r: Math.min(12, Math.max(2.5, Math.max(bbox.w, bbox.h) * 0.9)), intensity: HEAT_INTENSITY.MODERATE },
    };
    const d = retype(blank, type, capture, insp.isoCode, rateCard);
    remember(`${typeWord(type)} added`);
    setMode({ kind: 'saving' });
    const id = await addDefect(insp.id, side, { ...d, age: hasEarlier ? 'NEW' : 'EXISTING' });
    setPickedId(id);
    setMode(id ? { kind: 'change' } : JUDGE);
  };

  const edits = capture.rustScan?.edits ?? { removed: [], added: [] };
  const toggleSpot = (p: [number, number]) => {
    const scan = capture.rustScan!;
    const i = spotAt(rustSpots(scan), p);
    const kept = scan.spots.map((_, n) => n).filter((n) => !edits.removed.includes(n));
    remember('rust spot removed');
    correctRust(insp.id, side, i < kept.length
      ? { ...edits, removed: [...edits.removed, kept[i]] }
      : { ...edits, added: edits.added.filter((_, n) => n !== i - kept.length) });
  };

  const finishSide = () => {
    remember(`${SIDE_LABEL[side]} finished`);
    updateCheck(insp.id, (c) => ({ ...c, sides: [...new Set([...c.sides, side])] }));
    const order = [...SIDES.slice(SIDES.indexOf(side) + 1), ...SIDES.slice(0, SIDES.indexOf(side))];
    go(order.find((s) => !progress[s].done) ?? 'finish');
  };

  /* Keys: Enter = correct, Delete = not damage, Esc = back, Ctrl+Z = undo. */
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keys.current = (e) => {
      const el = e.target as HTMLElement;
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) || locked) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
      if (e.key === 'Escape') { setMode(JUDGE); setFitted(null); return; }
      if (step === 'finish' || !selected || mode.kind === 'draw' || mode.kind === 'rust' || mode.kind === 'saving') return;
      if (e.key === 'Enter' && !/^(BUTTON|A|SUMMARY)$/.test(el.tagName)) confirm(selected);
      if (e.key === 'Delete') reject(selected);
    };
  });
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  // Leaving the page ends undo: the findings may be changed elsewhere in the meantime.
  // Findings that were taken off can then really go from the database.
  const flush = useRef(flushRemoved);
  useEffect(() => {
    flush.current = flushRemoved;
  });
  useEffect(() => () => {
    setPast([]);
    flush.current(insp.id);
  }, [insp.id]);

  const last = past[past.length - 1];
  const nextStep = SIDES.slice(SIDES.indexOf(side) + 1).find((s) => !progress[s].done) ?? SIDES.find((s) => s !== side && !progress[s].done) ?? 'finish';

  /* ---------------- the card that says what to do now ---------------- */

  const card = () => {
    if (!here.hasPhoto) {
      return (
        <Task title="No photo of this side" text="Nothing could be checked here. Take a photo and scan again, or go on without it. The report will say this side was not inspected.">
          <Link href="/scan" className={`${btn.secondary} ${big} w-full`}>Upload photos</Link>
          {!here.looked && <button type="button" onClick={finishSide} className={`${btn.secondary} ${big} w-full`}>Go on without this side</button>}
        </Task>
      );
    }
    if (mode.kind === 'saving') return <p role="status" className="text-sm text-ink-2">Saving…</p>;
    if (mode.kind === 'draw') {
      return (
        <Task title={`Mark the ${typeWord(mode.type).toLowerCase()}`} text={`Drag a box around it on the photo, as tight as you can. ${mode.type === 'SCRATCH' ? 'Its length and price follow from the box; type the real length after that if it bends.' : 'Size and price follow from the box.'}`}>
          <button type="button" onClick={() => setMode(JUDGE)} className={`${btn.secondary} ${big} w-full`}>Cancel</button>
        </Task>
      );
    }
    if (mode.kind === 'rust' && capture.rustScan) {
      const scan = capture.rustScan;
      return (
        <Task title="Correct the rust" text="Click a blue spot that is not rust to remove it. Draw around rust that was missed to add it.">
          <ul className="grid grid-cols-2 gap-1.5 text-sm">
            {scan.panels.map((p) => (
              <li key={p.index} className={`rounded-md border px-2.5 py-1.5 ${p.pct > scan.thresholdPct ? 'border-stop bg-stop-50' : 'border-line'}`}>
                <strong>{panelCode(side, p.index)}</strong> <span className="tabular-nums">{p.pct.toFixed(1)}%</span>
                {p.modelPct !== undefined && Math.abs(p.modelPct - p.pct) >= 0.05 && <span className="block text-xs text-ink-3">AI said {p.modelPct.toFixed(1)}%</span>}
              </li>
            ))}
          </ul>
          <p className="text-sm text-ink-3">A panel above {scan.thresholdPct}% is charged as a whole.</p>
          <button type="button" onClick={() => setMode(JUDGE)} className={`${btn.primary} ${big} w-full`}><Check className="w-4 h-4" />Rust is right now</button>
        </Task>
      );
    }
    if (selected) return findingCard(selected);
    if (smallOpen.length > 0) {
      return (
        <Task title={`${count(smallOpen.length, 'small mark')} left`} text="None of these is charged. Look at the photo; click a mark if it looks wrong or worse than small.">
          <button
            type="button"
            onClick={() => { remember(`${count(smallOpen.length, 'small mark')} confirmed`); markChecked(smallOpen.map((d) => d.id)); }}
            className={`${btn.primary} ${big} w-full`}
          >
            <Check className="w-4 h-4" />{smallOpen.length === 1 ? 'It is right' : `All ${smallOpen.length} are right`}
          </button>
        </Task>
      );
    }
    if (!here.looked) {
      const blind = DAMAGE_CLASSES.filter((c) => !c.detected || (c.id === 'rust' && !capture.rustScan) || (c.trial && !hasPanels(side))).map((c) => c.label.toLowerCase());
      return (
        <Task title="Did the AI miss anything?" text="Look over the whole photo once, from left to right.">
          {blind.length > 0 && (
            <p className="rounded-md bg-signal-50 px-3 py-2 text-sm text-signal-700">
              The AI does not look for <strong>{blind.join(', ').replace(/, ([^,]*)$/, ' or $1')}</strong> here. Only you can find those.
            </p>
          )}
          {hasPanels(side) && <p className="rounded-md bg-harbor-50 px-3 py-2 text-sm text-harbor-700">Finding holes and scratches is still a trial and many are missed. Look for them yourself too.</p>}
          <button type="button" onClick={finishSide} className={`${btn.primary} ${big} w-full`}><Check className="w-4 h-4" />Nothing is missing</button>
        </Task>
      );
    }
    return (
      <Task title={`${SIDE_LABEL[side]} is done`} text="Click a finding to look at it again.">
        <button type="button" onClick={() => go(nextStep)} className={`${btn.primary} ${big} w-full`}>
          {nextStep === 'finish' ? 'Go to sign off' : `Next: ${SIDE_LABEL[nextStep].toLowerCase()}`}<ChevronRight className="w-4 h-4" />
        </button>
      </Task>
    );
  };

  function findingCard(d: DefectItem) {
    const cls = classOf(d.type);
    const isPanel = Boolean(d.rustPanel);
    const scan = capture.rustScan;
    const { billable } = reviewOf(d, rules);
    const o = overlapsOf(d, capture);
    const rows: [string, React.ReactNode][] = [
      ['Where', isPanel ? `Panel ${panelCode(side, d.panelSection)}, ${PANEL_NAME[d.panelSection]}` : capital(PANEL_NAME[d.panelSection] ?? SIDE_LABEL[side])],
      isPanel
        ? ['Rust', `${scan?.panels.find((p) => p.index === d.panelSection)?.pct.toFixed(1) ?? '?'}% of the panel`]
        : ['Size', [d.type === 'SCRATCH' && d.lengthCm != null ? null : `${Math.round(d.areaCm2).toLocaleString('en-US')} cm²`, showsLength(d.type) && d.lengthCm != null ? `${d.lengthCm.toFixed(0)} cm long` : null, depthText(d)].filter(Boolean).join(', ')],
      ['How bad', capital(SEVERITY_WORD[d.severity])],
      ['Price', <>{money(calculateDefectCost(d, rateCard))}<span className="block text-xs font-normal text-ink-3">{explainCost(d, rateCard)}</span></>],
      ['Charged', <span key="c" className={billable ? 'text-signal-700' : ''}>{billable ? 'Yes' : 'No'}<span className="block text-xs font-normal text-ink-3">{explainCharge(d, rateCard)}</span></span>],
    ];
    const left = here.main.filter(isOpen).length;
    const also = [
      d.unconfirmed ? `${cls.label} detection is a trial. Is this really a ${cls.label.toLowerCase()}? It gets a price only after you press Correct.${d.isNewDamage ? ` Check the earlier photo too: older scans were not checked for ${cls.id === 'hole' ? 'holes' : 'scratches'}.` : ''}` : null,
      d.type === 'SCRATCH' && d.unconfirmed ? 'The length follows the dashed line. Priced as paint only; if bare metal shows, set that under Change.' : null,
      !isManual(d) && !isPanel && d.confidence < UNSURE ? `The AI is only ${Math.round(d.confidence * 100)}% sure of this one.` : null,
      o.rust >= 0.1 ? `Rust covers ${Math.round(o.rust * 100)}% of this spot.` : null,
      ...o.others.map((x) => `${typeWord(x.type)} ${x.markerNumber} is on the same spot.`),
      o.panel && billable && reviewOf(o.panel, rules).billable ? `Panel ${panelCode(side, o.panel.panelSection)} around it is already charged for rust as a whole.` : null,
    ].filter(Boolean);
    return (
      <div className="space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="flex items-center gap-2 font-display text-2xl font-semibold text-ink">
            <span className="w-3.5 h-3.5 rounded-sm" style={{ backgroundColor: getDefectColor(d.type).stroke }} />
            {cls.label} {d.markerNumber}
            {d.unconfirmed && <span className="rounded bg-signal-50 px-1.5 py-0.5 font-sans text-xs font-semibold text-signal-700">Trial</span>}
          </h2>
          <span className="text-sm text-ink-3">{isOpen(d) ? (here.main.includes(d) ? `${left} to check` : 'Small mark') : isManual(d) ? 'Added by hand' : 'Checked'}</span>
        </div>
        {!isPanel && <CloseUp capture={capture} box={d.bbox} line={d.type === 'SCRATCH' ? d.line : undefined} color={getDefectColor(d.type).stroke} onResize={mode.kind === 'change' ? (bbox) => setFitted({ id: d.id, bbox }) : undefined} />}

        {mode.kind === 'change' && !isPanel ? changeForm(d) : (
          <>
            <dl className="text-sm">
              {rows.map(([k, v]) => (
                <div key={k} className="grid grid-cols-[5rem_1fr] gap-2 py-1.5 border-b border-line last:border-0">
                  <dt className="text-ink-3">{k}</dt>
                  <dd className="font-medium text-ink">{v}</dd>
                </div>
              ))}
            </dl>
            {also.length > 0 && <p className="rounded-md bg-harbor-50 px-3 py-2 text-sm text-harbor-700">{also.join(' ')}</p>}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => confirm(d)} className={`${btn.primary} ${big}`} title="Enter"><Check className="w-4 h-4" />Correct</button>
              <button type="button" onClick={() => reject(d)} className={`${btn.secondary} ${big} hover:border-stop hover:text-stop`} title="Delete">
                <X className="w-4 h-4" />{isPanel ? 'Do not charge' : 'Not damage'}
              </button>
              <button type="button" onClick={() => setMode({ kind: isPanel ? 'rust' : 'change' })} className={`${btn.secondary} ${big} col-span-2`}>
                {isPanel ? 'Correct the rust area' : 'Change type, size or price'}
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  function changeForm(d: DefectItem) {
    const measured = (patch: Pick<Partial<DefectItem>, 'lengthCm' | 'depthMm' | 'toMetal'>) => change(d, measurementPatch(d, patch, rateCard));
    const number = (v: string) => (v.trim() === '' || !(Number(v) >= 0) ? undefined : Number(v));
    const byRule = showsLength(d.type) ? d.lengthCm != null : takesDepth(d.type) && d.depthMm != null;
    const label = 'block text-sm text-ink-2';
    return (
      <div className="space-y-3">
        <p className="text-sm text-ink-2">Drag the round handles to fit the box around the damage, then press Correct now.</p>
        <div role="group" aria-label="Type of damage" className="grid grid-cols-4 gap-1.5">
          {MARKABLE_TYPES.map((t) => (
            <button key={t} type="button" aria-pressed={classOf(d.type) === classOf(t)} onClick={() => classOf(d.type) !== classOf(t) && change(d, typePatch(retype(d, t, capture, insp.isoCode, rateCard)), `changed to ${typeWord(t).toLowerCase()}`)} className={`h-9 rounded-md border text-sm ${classOf(d.type) === classOf(t) ? 'border-harbor bg-harbor-50 font-semibold text-harbor' : 'border-line-strong text-ink-2 hover:border-harbor'}`}>
              {typeWord(t)}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className={label}>How bad
            <select value={d.severity} disabled={byRule} onChange={(e) => { const severity = e.target.value as SeverityLevel; change(d, { severity, label: defectLabel(d.type, severity) }); }} className={`${fieldInline} mt-1 w-full disabled:bg-yard`}>
              {SEVERITY_ORDER.map((s) => <option key={s} value={s}>{capital(SEVERITY_WORD[s])}</option>)}
            </select>
          </label>
          {takesDepth(d.type) && (
            <label className={label}>Measured depth, mm
              <input inputMode="decimal" placeholder="Not measured" key={`${d.id} ${d.depthMm}`} defaultValue={d.depthMm ?? ''} onBlur={(e) => { const v = number(e.target.value); if (v !== d.depthMm) measured({ depthMm: v }); }} className={`${fieldInline} mt-1 w-full`} />
            </label>
          )}
          {showsLength(d.type) && (
            <label className={label}>Length, cm
              <input inputMode="decimal" key={`${d.id} ${d.lengthCm}`} defaultValue={d.lengthCm ?? ''} onBlur={(e) => { const v = number(e.target.value); if (v === undefined || v === d.lengthCm) return; if (fitted?.id === d.id) setFitted({ ...fitted, lengthCm: v }); else measured({ lengthCm: v }); }} className={`${fieldInline} mt-1 w-full`} />
            </label>
          )}
        </div>
        {d.type === 'SCRATCH' && (
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(d.toMetal)} onChange={(e) => measured({ toMetal: e.target.checked })} className="w-4 h-4 accent-harbor" />Down to bare metal</label>
        )}
        {hasEarlier && (
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.isNewDamage} onChange={(e) => change(d, { age: e.target.checked ? 'NEW' : 'EXISTING' })} className="w-4 h-4 accent-harbor" />New since the earlier scan</label>
        )}
        <p className="text-sm text-ink-2">
          {d.type === 'SCRATCH' && d.lengthCm != null ? `${d.lengthCm.toFixed(0)} cm` : `${Math.round(d.areaCm2).toLocaleString('en-US')} cm²`}, <strong className="text-ink">{money(calculateDefectCost(d, rateCard))}</strong>, {reviewOf(d, rules).billable ? 'charged' : 'not charged'}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => confirm(d)} className={`${btn.primary} ${big}`}><Check className="w-4 h-4" />Correct now</button>
          <button type="button" onClick={() => reject(d)} className={`${btn.secondary} ${big} hover:border-stop hover:text-stop`}><X className="w-4 h-4" />Not damage</button>
        </div>
      </div>
    );
  }

  /* ---------------- page ---------------- */

  return (
    <div className="space-y-4">
      <header className={`${panel} px-4 py-3 flex flex-wrap items-center gap-x-6 gap-y-3`}>
        <div>
          <h1 className="sr-only">Final check</h1>
          <ContainerMark id={insp.containerId} />
          <div className="mt-0.5 flex items-center gap-3 text-sm text-ink-2">{insp.stage}<StatusTag status={insp.status} /></div>
        </div>
        <ol className="order-last basis-full xl:order-none xl:basis-0 flex-1 min-w-0 flex flex-wrap gap-1.5" aria-label="Steps">
          {[...SIDES, 'finish' as const].map((s) => {
            const p = s === 'finish' ? null : progress[s];
            const done = p ? p.done : approved;
            return (
              <li key={s} className="flex-1 min-w-28">
                <button type="button" onClick={() => go(s)} aria-current={step === s ? 'step' : undefined} className={`w-full h-12 px-3 rounded-md border text-left flex items-center gap-2 ${step === s ? 'border-harbor bg-harbor-50' : 'border-line hover:border-line-strong'}`}>
                  {done ? <Check className="w-4 h-4 text-ok shrink-0" /> : <Circle className="w-4 h-4 text-ink-3 shrink-0" />}
                  <span className="min-w-0 leading-tight">
                    <span className="block text-sm font-semibold text-ink truncate">{s === 'finish' ? 'Sign off' : SIDE_LABEL[s]}</span>
                    <span className="block text-xs text-ink-3 truncate">
                      {!p ? (approved ? 'Approved' : 'Last step') : !p.hasPhoto ? 'No photo' : p.done ? 'Checked' : p.open ? `${p.open} to check` : 'Look it over'}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        <button type="button" onClick={undo} disabled={!last || locked} title="Ctrl+Z" className={`${btn.secondary} ml-auto disabled:opacity-50`}><Undo2 className="w-4 h-4" />Undo</button>
      </header>

      <p className="sr-only" role="status">{last?.what}</p>
      {checkSaveFailed && <p role="alert" className="rounded-md bg-stop-50 px-4 py-2.5 text-sm text-stop">This browser is out of storage, so your check is not being kept. Finish it before closing the page.</p>}
      {locked && !approved && session && <Notice tone="info">You can look, but only the person who made this scan or a supervisor can correct it.</Notice>}
      {approved && (
        <p className="rounded-md bg-ok-50 px-4 py-2.5 text-sm text-ok">
          Approved{insp.reviewedBy ? ` by ${insp.reviewedBy}, ${insp.reviewedAt}` : ''}. Nothing can be changed.
        </p>
      )}

      {step === 'finish' ? signOff() : (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_22rem] gap-4 items-start">
          <section className={`${panel} p-3 min-w-0 lg:sticky lg:top-20`} aria-label={`${SIDE_LABEL[side]} photo`}>
            {here.hasPhoto && <div className="mb-3"><DamageFilter defects={capture.defects} shown={shown} onChange={setShown} /></div>}
            <ReviewPhoto
              // The finding being judged stays visible; correcting rust needs the rust.
              capture={mode.kind === 'rust' ? capture : onlyShown(capture, shown, selected?.id)}
              checked={check.checked}
              selected={mode.kind === 'draw' || mode.kind === 'rust' ? undefined : selected}
              onSelect={(id) => { setPickedId(id); setFitted(null); setMode(JUDGE); }}
              drawing={mode.kind === 'draw'}
              rustMode={mode.kind === 'rust'}
              onDrawn={(shape) => {
                if (mode.kind === 'draw') add(mode.type, shape);
                else { remember('rust added'); correctRust(insp.id, side, { ...edits, added: [...edits.added, shape] }); }
              }}
              onSpot={toggleSpot}
            />
            {here.hasPhoto && !locked && (
              <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                <span className="text-ink-2">Missed by the AI?</span>
                {DAMAGE_CLASSES.map((c) => {
                  const type = c.types[0];
                  const rustArea = type === 'RUST' && hasPanels(side) && Boolean(capture.rustScan);
                  const on = rustArea ? mode.kind === 'rust' : mode.kind === 'draw' && mode.type === type;
                  return (
                    <button key={c.id} type="button" aria-pressed={on} onClick={() => setMode(on ? JUDGE : rustArea ? { kind: 'rust' } : { kind: 'draw', type })} className={`${btn.secondary} ${on ? 'border-harbor bg-harbor-50 text-harbor' : ''}`}>
                      <Plus className="w-4 h-4" />{c.label}
                      <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: classColor(c) }} />
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <div className="space-y-4 min-w-0">
            <section className={`${panel} p-4`} aria-label="What to do now" inert={locked}>{card()}</section>
            {capture.defects.length > 0 && (
              <details className={panel}>
                <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-ink">All {capture.defects.length} on this side</summary>
                <ul className="max-h-72 overflow-y-auto border-t border-line">
                  {[...here.main, ...here.small].map((d) => (
                    <li key={d.id}>
                      <button type="button" onClick={() => { setPickedId(d.id); setFitted(null); setMode(JUDGE); }} aria-current={selected?.id === d.id} className={`w-full px-4 py-2 flex items-center gap-2.5 text-left text-sm hover:bg-yard ${selected?.id === d.id ? 'bg-harbor-50' : ''}`}>
                        <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: getDefectColor(d.type).stroke }} />
                        <span className="flex-1">{classOf(d.type).label} {d.markerNumber}<span className="text-ink-3">, {SEVERITY_WORD[d.severity]}</span></span>
                        {isOpen(d) ? <span className="text-xs text-ink-3">To check</span> : <Check className="w-4 h-4 text-ok" aria-label="Checked" />}
                      </button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </div>
      )}
    </div>
  );

  function signOff() {
    const groups = inspectionGroups(insp, rateCard);
    const all = SIDES.flatMap((s) => insp.captures[s].defects);
    const open = SIDES.filter((s) => !progress[s].done);
    const noPhoto = SIDES.filter((s) => !progress[s].hasPhoto);
    const name = session?.name ?? '';
    const decide = async (status: 'Approved' | 'Flagged') => {
      if (!(await updateInspectionStatus(insp.id, status))) return;
      if (status === 'Approved') router.push(`/reports?id=${insp.id}`);
      else router.push('/approvals');
    };
    return (
      <section className={`${panel} max-w-3xl mx-auto p-5 md:p-6 space-y-5`} aria-label="Sign off">
        <div>
          <h2 className="font-display text-2xl font-semibold text-ink">Sign off</h2>
          <p className="mt-1 text-sm text-ink-2">
            {count(all.filter((d) => !isManual(d)).length, 'finding')} by the AI kept, {check.removed.length} removed, {all.filter(isManual).length} added by hand.
          </p>
        </div>
        <table className="w-full text-sm">
          <thead><tr className="border-b border-line text-left text-ink-3"><th className="py-2 font-medium">Damage</th><th className="py-2 font-medium text-right">Findings</th><th className="py-2 font-medium text-right">Charged</th><th className="py-2 font-medium text-right">To charge</th></tr></thead>
          <tbody className="tabular-nums">
            {groups.map((g) => (
              <tr key={g.id} className="border-b border-line">
                <td className="py-2"><span className="inline-flex items-center gap-2"><span className="w-3 h-3 rounded-sm" style={{ backgroundColor: classColor(g) }} />{g.label}{!g.detected && <span className="text-xs text-ink-3">by hand only</span>}{g.trial && <span className="text-xs text-ink-3">trial</span>}</span></td>
                <td className="py-2 text-right">{g.defects.length}</td>
                <td className="py-2 text-right">{g.chargedCount}</td>
                <td className="py-2 text-right font-semibold">{money(g.charged)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr className="text-base"><th className="py-3 text-left font-semibold" colSpan={3}>Total to charge</th><td className="py-3 text-right font-display text-2xl font-semibold text-harbor">{money(groups.reduce((s, g) => s + g.charged, 0))}</td></tr></tfoot>
        </table>
        {noPhoto.length > 0 && (
          <p className="flex gap-2 rounded-md bg-signal-50 px-3 py-2 text-sm text-signal-700"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />Not inspected, no photo: {noPhoto.map((s) => SIDE_LABEL[s].toLowerCase()).join(', ')}.</p>
        )}
        {open.length > 0 && !locked && (
          <div className="rounded-md border border-line p-3">
            <p className="text-sm font-medium text-ink">Finish these first:</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {open.map((s) => <button key={s} type="button" onClick={() => go(s)} className={btn.secondary}>{SIDE_LABEL[s]}{progress[s].open ? `, ${progress[s].open} to check` : ''}<ChevronRight className="w-4 h-4" /></button>)}
            </div>
          </div>
        )}
        {!locked && !session?.supervisor && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-ink-2">
              {open.length > 0 ? 'When every side is checked, a supervisor approves or flags this scan.' : 'Your check is done. A supervisor approves or flags this scan.'}
            </p>
            <Link href="/approvals" className={`${open.length > 0 ? btn.secondary : btn.primary} ${big}`}>Back to approvals</Link>
          </div>
        )}
        {!locked && session?.supervisor && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={open.length > 0} onClick={() => decide('Approved')} className={`${btn.primary} ${big} px-6`}><Check className="w-4 h-4" />Approve{name ? ` as ${name}` : ''}</button>
            <button type="button" disabled={insp.status === 'Flagged'} onClick={() => decide('Flagged')} className={`${btn.secondary} ${big} hover:border-stop hover:text-stop`}><AlertTriangle className="w-4 h-4" />Flag for a second look</button>
          </div>
        )}
        {locked && <Link href={`/reports?id=${insp.id}`} className={`${btn.primary} ${big}`}>Open survey report</Link>}
      </section>
    );
  }
}

/** One instruction and what to press. */
function Task({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <h2 className="font-display text-2xl font-semibold text-ink">{title}</h2>
      <p className="text-sm text-ink-2">{text}</p>
      {children}
    </div>
  );
}
