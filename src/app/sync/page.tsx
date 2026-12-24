'use client';

import React from 'react';
import { useScanner } from '@/context/ScannerContext';
import { DefectType, MeasureRules, SeverityLevel } from '@/types/cdd';
import { PageHeader, panel } from '@/components/ui';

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

export default function RepairRatesPage() {
  const { rateCard, updateRatePerCm2, updateMeasureRules } = useScanner();

  return (
    <div className="space-y-6">
      <PageHeader title="Repair rates" description="The repair prices used for estimates. These are example prices, not the depot tariff, and changes here are not saved to the database yet." />

        <section className={`max-w-2xl ${panel} overflow-hidden`}>
          <div className="px-4 py-3 border-b border-line">
            <h2 className="font-display text-xl font-semibold">Repair rate card</h2>
            <p className="text-sm text-ink-3">Prices in rupiah per cm² of damage, used until a scratch length or dent depth is known.</p>
          </div>
          <ul className="divide-y divide-line">
            {DEFECT_TYPES.map(({ type, label }) => (
              <li key={type} className="px-4 py-2 flex items-center justify-between gap-3">
                <label htmlFor={`rate-${type}`} className="text-sm text-ink">
                  {label}
                  {type === 'SEAL_ANOMALY' && <span className="block text-xs text-ink-3">Fixed charge per container</span>}
                </label>
                <div className="flex items-center gap-2">
                  <span className="text-sm text-ink-3">Rp</span>
                  <input
                    id={`rate-${type}`}
                    type="number"
                    min={0}
                    value={rateCard.ratesPerCm2Idr[type]}
                    onChange={(e) => updateRatePerCm2(type, Number(e.target.value))}
                    className="w-28 h-8 px-2 rounded-md border border-line-strong text-right text-sm focus:outline-none focus:border-harbor focus:ring-2 focus:ring-harbor-100"
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>

      <SizePrices rules={rateCard.measure} onChange={updateMeasureRules} />
    </div>
  );
}

const SEVERITY_NAME: Record<SeverityLevel, string> = { SLIGHTLY: 'Light', MINOR: 'Minor', MODERATE: 'Moderate', MAJOR: 'Major' };
const numField =
  'h-8 px-2 rounded-md border border-line-strong text-right text-sm tabular-nums focus:outline-none focus:border-harbor focus:ring-2 focus:ring-harbor-100';

function Num({ value, onChange, label, width = 'w-24' }: { value: number; onChange: (v: number) => void; label: string; width?: string }) {
  return (
    <input
      type="number"
      min={0}
      aria-label={label}
      value={value}
      onChange={(e) => onChange(Math.max(0, Number(e.target.value)))}
      className={`${numField} ${width}`}
    />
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
            <p className="text-sm text-ink-3">Photos cannot show depth, so the surveyor measures it with a straight edge and gauge.</p>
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
                      className="h-8 w-full min-w-36 px-2 rounded-md border border-line-strong text-sm focus:outline-none focus:border-harbor focus:ring-2 focus:ring-harbor-100"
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
      <p className="mt-2 text-xs text-ink-3">These prices are examples. Replace them with the depot tariff.</p>
    </section>
  );
}