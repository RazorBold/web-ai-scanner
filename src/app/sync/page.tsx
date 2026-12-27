'use client';

import React, { useEffect, useState } from 'react';
import { useScanner } from '@/context/ScannerContext';
import type { DefectType, MeasureRules, RateCard, SeverityLevel } from '@/types/cdd';
import { SaveError } from '@/lib/inspections';
import { formatCurrency, priceDefect } from '@/lib/iso6346';
import { severityFromArea } from '@/lib/measure';
import { saveRates } from '@/lib/rates';
import { RUST_LIMIT } from '@/lib/rust';
import { PageHeader, btn, panel } from '@/components/ui';

const DEFECT_TYPES: { type: DefectType; label: string }[] = [
  { type: 'DENT', label: 'Dent' },
  { type: 'DEFORMATION', label: 'Deformation' },
  { type: 'RUST', label: 'Rust' },
  { type: 'SCRATCH', label: 'Scratch' },
  { type: 'CRACK', label: 'Crack' },
  { type: 'HOLE', label: 'Hole' },
  { type: 'STAIN', label: 'Stain' },
  { type: 'SEAL_ANOMALY', label: 'Seal problem' },
];

const SEVERITY_NAME: Record<SeverityLevel, string> = { SLIGHTLY: 'Light', MINOR: 'Minor', MODERATE: 'Moderate', MAJOR: 'Major' };
const SEVERITIES = Object.keys(SEVERITY_NAME) as SeverityLevel[];

const numField =
  'h-8 px-2 rounded-md border border-line-strong bg-paper text-right text-sm tabular-nums focus:outline-none focus:border-harbor focus:ring-2 focus:ring-harbor-100 disabled:bg-yard disabled:text-ink-2';

function Num({ value, onChange, label, width = 'w-24', step }: { value: number; onChange: (v: number) => void; label: string; width?: string; step?: number }) {
  return (
    <input
      type="number"
      min={0}
      step={step ?? 'any'}
      aria-label={label}
      value={value}
      onChange={(e) => onChange(Math.max(0, Number(e.target.value)))}
      className={`${numField} ${width}`}
    />
  );
}

function Row({ label, note, children }: { label: string; note?: string; children: React.ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-3 px-4 py-2">
      <span className="text-sm text-ink">
        {label}
        {note && <span className="block text-xs text-ink-3">{note}</span>}
      </span>
      <span className="flex shrink-0 items-center gap-2 text-sm text-ink-3">{children}</span>
    </li>
  );
}

function Card({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  return (
    <section className={`${panel} overflow-hidden`}>
      <div className="border-b border-line px-4 py-3">
        <h2 className="font-display text-xl font-semibold">{title}</h2>
        <p className="text-sm text-ink-3">{note}</p>
      </div>
      {children}
    </section>
  );
}

/** Contoh hitungan dengan harga yang sedang diisi, supaya akibatnya terlihat sebelum disimpan. */
function TryIt({ card }: { card: RateCard }) {
  const [type, setType] = useState<DefectType>('DENT');
  const [area, setArea] = useState(406.4);
  const severity = severityFromArea(type, area, card.areaLimits) ?? 'MINOR';
  const { cost, how } = priceDefect({ type, areaCm2: area, severity }, card);
  return (
    <Card title="Try a calculation" note="Uses the prices on this page, including changes you have not saved.">
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <select aria-label="Damage type" value={type} onChange={(e) => setType(e.target.value as DefectType)} className={`${numField} text-left`}>
            {DEFECT_TYPES.filter((d) => d.type !== 'SEAL_ANOMALY').map((d) => <option key={d.type} value={d.type}>{d.label}</option>)}
          </select>
          <span className="flex items-center gap-2 text-ink-3"><Num value={area} onChange={setArea} label="Example area, cm²" /> cm²</span>
          <span className="text-ink">{SEVERITY_NAME[severity]}</span>
        </div>
        <p>
          <span className="font-display text-2xl font-semibold text-harbor">{formatCurrency(cost, card.currency)}</span>
          <span className="block text-sm text-ink-3">{how}</span>
        </p>
      </div>
    </Card>
  );
}

/** Price lists by size: scratches by length, dents by depth, each with a normal-wear minimum. */
function SizePrices({ rules, onChange }: { rules: MeasureRules; onChange: (r: MeasureRules) => void }) {
  const s = rules.scratchTiers;
  const d = rules.dentTiers;
  const setScratch = (i: number, patch: Partial<MeasureRules['scratchTiers'][number]>) =>
    onChange({ ...rules, scratchTiers: s.map((t, j) => (j === i ? { ...t, ...patch } : t)) });
  const setDent = (i: number, patch: Partial<MeasureRules['dentTiers'][number]>) =>
    onChange({ ...rules, dentTiers: d.map((t, j) => (j === i ? { ...t, ...patch } : t)) });
  const lowerCm = (i: number) => (i === 0 ? rules.scratchMinCm : s[i - 1].upToCm ?? 0);
  const lowerMm = (i: number) => (i === 0 ? rules.dentMinMm : d[i - 1].upToMm ?? 0);

  return (
    <section>
      <h2 className="font-display text-xl font-semibold">Prices by size</h2>
      <p className="text-sm text-ink-2 mb-3 max-w-3xl">
        Once a scratch has a length or a dent has a depth, these lists set how bad it is and what it costs, in place of the per-cm² rate.
        Anything under the minimum counts as normal wear and is not charged.
      </p>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div className={`${panel} overflow-hidden`}>
          <div className="px-4 py-3 border-b border-line">
            <h3 className="font-semibold text-ink">Scratches, by length</h3>
            <p className="text-sm text-ink-3">Length is measured from the marker box; the surveyor can correct it.</p>
          </div>
          <div className="px-4 py-3 flex items-center justify-between gap-3 border-b border-line bg-yard/60">
            <label htmlFor="scratch-min" className="text-sm text-ink">Normal wear below</label>
            <span className="flex items-center gap-2 text-sm text-ink-3">
              <input id="scratch-min" type="number" min={0} value={rules.scratchMinCm} onChange={(e) => onChange({ ...rules, scratchMinCm: Math.max(0, Number(e.target.value)) })} className={`${numField} w-20`} />
              cm
            </span>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-ink-3 text-left border-b border-line">
                <th className="py-2 px-4 font-medium">Length</th>
                <th className="py-2 px-3 font-medium whitespace-nowrap">Counts as</th>
                <th className="py-2 px-3 font-medium text-right">Paint only, Rp</th>
                <th className="py-2 px-4 font-medium text-right">Bare metal, Rp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {s.map((t, i) => (
                <tr key={i}>
                  <td className="py-2 px-4 whitespace-nowrap text-ink-2">
                    {t.upToCm == null ? (
                      <>Over {lowerCm(i)} cm</>
                    ) : (
                      <span className="inline-flex items-center gap-1.5">
                        {lowerCm(i)} to
                        <Num value={t.upToCm} onChange={(v) => setScratch(i, { upToCm: v })} label={`Scratch tier ${i + 1} upper length, cm`} width="w-20" />
                        cm
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-3 text-ink">{SEVERITY_NAME[t.severity]}</td>
                  <td className="py-2 px-3 text-right">
                    <Num value={t.paintIdr} onChange={(v) => setScratch(i, { paintIdr: v })} label={`Scratch tier ${i + 1}, paint only`} />
                    {t.upToCm == null && <span className="block text-xs text-ink-3">per cm</span>}
                  </td>
                  <td className="py-2 px-4 text-right">
                    <Num value={t.metalIdr} onChange={(v) => setScratch(i, { metalIdr: v })} label={`Scratch tier ${i + 1}, bare metal`} />
                    {t.upToCm == null && <span className="block text-xs text-ink-3">per cm</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className={`${panel} overflow-hidden`}>
          <div className="px-4 py-3 border-b border-line">
            <h3 className="font-semibold text-ink">Dents and deformation, by depth</h3>
            <p className="text-sm text-ink-3">Only for a depth the surveyor measured with a gauge. The depth guessed from a photo never uses these prices.</p>
          </div>
          <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-yard/60">
            <span className="flex items-center gap-2 text-sm">
              <label htmlFor="dent-min" className="text-ink">Normal wear below</label>
              <input id="dent-min" type="number" min={0} value={rules.dentMinMm} onChange={(e) => onChange({ ...rules, dentMinMm: Math.max(0, Number(e.target.value)) })} className={`${numField} w-20`} />
              <span className="text-ink-3">mm</span>
            </span>
            <span className="flex items-center gap-2 text-sm">
              <label htmlFor="dent-wide" className="text-ink">At least {SEVERITY_NAME[d[1]?.severity ?? 'MODERATE'].toLowerCase()} when wider than</label>
              <input id="dent-wide" type="number" min={0} value={rules.dentWideCm} onChange={(e) => onChange({ ...rules, dentWideCm: Math.max(0, Number(e.target.value)) })} className={`${numField} w-20`} />
              <span className="text-ink-3">cm</span>
            </span>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-ink-3 text-left border-b border-line">
                <th className="py-2 px-4 font-medium">Depth</th>
                <th className="py-2 px-3 font-medium whitespace-nowrap">Counts as</th>
                <th className="py-2 px-3 font-medium">Repair</th>
                <th className="py-2 px-4 font-medium text-right">Price, Rp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {d.map((t, i) => (
                <tr key={i}>
                  <td className="py-2 px-4 whitespace-nowrap text-ink-2">
                    {t.upToMm == null ? (
                      <>Over {lowerMm(i)} mm</>
                    ) : (
                      <span className="inline-flex items-center gap-1.5">
                        {lowerMm(i)} to
                        <Num value={t.upToMm} onChange={(v) => setDent(i, { upToMm: v })} label={`Dent tier ${i + 1} upper depth, mm`} width="w-20" />
                        mm
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-3 text-ink">{SEVERITY_NAME[t.severity]}</td>
                  <td className="py-2 px-3">
                    <input
                      aria-label={`Dent tier ${i + 1} repair`}
                      value={t.action}
                      onChange={(e) => setDent(i, { action: e.target.value })}
                      className="h-8 w-full min-w-36 px-2 rounded-md border border-line-strong bg-paper text-sm disabled:bg-yard focus:outline-none focus:border-harbor focus:ring-2 focus:ring-harbor-100"
                    />
                  </td>
                  <td className="py-2 px-4 text-right">
                    <Num value={t.priceIdr} onChange={(v) => setDent(i, { priceIdr: v })} label={`Dent tier ${i + 1} price`} width="w-28" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function RustLimit({ limit, onChange }: { limit: number; onChange: (v: number) => void }) {
  return (
    <section id="rust-limit" className={`${panel} p-4 scroll-mt-48`}>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <label htmlFor="rust-limit-slider" className="font-display text-xl font-semibold">Rust limit per panel</label>
        <output htmlFor="rust-limit-slider" className="font-display text-2xl font-semibold text-harbor tabular-nums">{limit}%</output>
      </div>
      <p className="max-w-3xl text-sm text-ink-2">
        The left side, right side and roof are each cut into 4 panels. A panel with more rust than this is billed for its whole area, if the rust is new.
      </p>
      <input
        id="rust-limit-slider"
        type="range"
        min={RUST_LIMIT.min}
        max={RUST_LIMIT.max}
        step={1}
        value={limit}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-valuetext={`${limit} percent`}
        className="mt-3 w-full cursor-pointer accent-harbor disabled:cursor-default"
      />
      <div className="flex justify-between text-xs text-ink-3">
        <span>{RUST_LIMIT.min}%, stricter</span>
        <span>{RUST_LIMIT.max}%, looser</span>
      </div>
      <p className="mt-3 rounded-md bg-yard px-3 py-2 text-sm text-ink-2">
        Saved with the rates, so every computer uses the same limit. Earlier scans keep the limit they were judged by.
      </p>
    </section>
  );
}

export default function RepairRatesPage() {
  const { rates, setRates } = useScanner();
  const active = rates?.versions.find((v) => v.active);
  // Perubahan ditahan di sini sampai disimpan; tarif lama tetap dipakai di halaman lain
  const [draft, setDraft] = useState<{ baseId: string; card: RateCard } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!draft) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [draft]);

  if (!rates || !active) {
    return (
      <div className="space-y-6">
        <PageHeader title="Repair rates" description="The prices used for repair estimates." />
        <p className="text-sm text-ink-3">{rates ? 'This site has no rates yet. Ask an admin to add them.' : 'Loading the rates…'}</p>
      </div>
    );
  }

  const card = draft?.card ?? active.card;
  const change = (patch: Partial<RateCard>) => setDraft((d) => ({ baseId: d?.baseId ?? active.id, card: { ...(d?.card ?? active.card), ...patch } }));
  const limits = card.areaLimits;
  const setLimit = (patch: Partial<RateCard['areaLimits']>) => change({ areaLimits: { ...limits, ...patch } });
  const discard = () => {
    setDraft(null);
    setError('');
  };
  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setError('');
    try {
      setRates(await saveRates(draft.baseId, draft.card));
      setDraft(null);
    } catch (err) {
      setError(`Not saved. ${err instanceof SaveError ? err.message : 'Something went wrong.'}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Repair rates" description="The prices used for repair estimates. Saved changes apply to new scans; earlier scans keep the prices they were saved with." />

      <div className={`${panel} sticky top-20 z-10 flex flex-wrap items-center justify-between gap-3 px-4 py-3 lg:top-26`}>
        <div className="text-sm">
          <p className="font-semibold">
            Version {active.revision}{active.card.official ? ', depot tariff' : ', example prices'}
          </p>
          <p className="text-ink-3">Since {new Date(active.since).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}, by {active.by}</p>
        </div>
        {rates.canEdit ? (
          <div className="flex items-center gap-2">
            {draft && <button type="button" onClick={discard} disabled={saving} className={btn.secondary}>Discard changes</button>}
            <button type="button" onClick={save} disabled={!draft || saving} className={btn.primary}>{saving ? 'Saving…' : 'Save rates'}</button>
          </div>
        ) : (
          <p className="text-sm text-ink-3">Only a supervisor or admin can change these.</p>
        )}
        {error && <p role="alert" className="w-full text-sm text-stop">{error}</p>}
      </div>

      <fieldset disabled={!rates.canEdit || saving} className="min-w-0 space-y-6">
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={card.official} onChange={(e) => change({ official: e.target.checked })} className="mt-0.5 h-4 w-4 accent-harbor" />
          <span>
            These are the depot&apos;s official prices
            <span className="block text-ink-3">Until this is ticked, reports say that the prices are examples.</span>
          </span>
        </label>

        <p className={`${panel} px-4 py-3 text-sm`}>
          Estimate = <strong>area in cm²</strong> × <strong>price per cm²</strong> × <strong>severity factor</strong>
          <span className="block text-ink-3">A scratch with a length or a dent with a measured depth uses the price lists by size below instead.</span>
        </p>

        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
          <Card title="Price per cm²" note="In rupiah, for each type of damage.">
            <ul className="divide-y divide-line">
              {DEFECT_TYPES.map(({ type, label }) => (
                <Row key={type} label={label} note={type === 'SEAL_ANOMALY' ? 'Fixed charge for each finding' : undefined}>
                  Rp
                  <Num value={card.ratesPerCm2Idr[type]} onChange={(v) => change({ ratesPerCm2Idr: { ...card.ratesPerCm2Idr, [type]: v } })} label={`${label} price`} width="w-28" />
                </Row>
              ))}
              <Row label="Minimum price" note="Lowest price for one finding priced by area. 0 means no minimum.">
                Rp
                <Num value={card.minimumIdr} onChange={(v) => change({ minimumIdr: v })} label="Minimum price" width="w-28" />
              </Row>
            </ul>
          </Card>

          <div className="space-y-5">
            <Card title="Severity factor" note="Worse damage costs more per cm².">
              <ul className="divide-y divide-line">
                {SEVERITIES.map((s) => (
                  <Row key={s} label={SEVERITY_NAME[s]}>
                    ×
                    <Num value={card.severityMultiplier[s]} onChange={(v) => change({ severityMultiplier: { ...card.severityMultiplier, [s]: v } })} label={`${SEVERITY_NAME[s]} factor`} step={0.05} />
                  </Row>
                ))}
              </ul>
            </Card>
            <Card title="How bad it is, by area" note="Other types start as minor until someone changes them.">
              <ul className="divide-y divide-line">
                <Row label="Dent" note={`Minor below ${limits.dentModerateCm2} cm², major above ${limits.dentMajorCm2} cm²`}>
                  <Num value={limits.dentModerateCm2} onChange={(v) => setLimit({ dentModerateCm2: v })} label="Dent is moderate from, cm²" width="w-20" />
                  to
                  <Num value={limits.dentMajorCm2} onChange={(v) => setLimit({ dentMajorCm2: v })} label="Dent is moderate up to, cm²" width="w-20" />
                </Row>
                <Row label="Rust" note={`Light below ${limits.rustModerateCm2} cm², major above ${limits.rustMajorCm2} cm²`}>
                  <Num value={limits.rustModerateCm2} onChange={(v) => setLimit({ rustModerateCm2: v })} label="Rust is moderate from, cm²" width="w-20" />
                  to
                  <Num value={limits.rustMajorCm2} onChange={(v) => setLimit({ rustMajorCm2: v })} label="Rust is moderate up to, cm²" width="w-20" />
                </Row>
              </ul>
            </Card>
          </div>
        </div>

        <RustLimit limit={card.rustLimitPct} onChange={(rustLimitPct) => change({ rustLimitPct })} />

        <SizePrices rules={card.measure} onChange={(measure) => change({ measure })} />
      </fieldset>

      <TryIt card={card} />

      {rates.versions.length > 1 && (
        <Card title="Earlier versions" note="Scans saved during these periods keep these prices.">
          <ul className="divide-y divide-line">
            {rates.versions.map((v) => (
              <Row key={v.id} label={`Version ${v.revision}${v.active ? ', in use' : ''}`} note={`Dent Rp ${v.card.ratesPerCm2Idr.DENT}, rust Rp ${v.card.ratesPerCm2Idr.RUST} per cm², rust limit ${v.card.rustLimitPct}%`}>
                {new Date(v.since).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}, {v.by}
              </Row>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
