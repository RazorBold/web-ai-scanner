'use client';

import React, { useState } from 'react';
import { RefreshCw, Send } from 'lucide-react';
import { useScanner } from '@/context/ScannerContext';
import { DefectType, DeploymentMode, MeasureRules, SeverityLevel } from '@/types/cdd';
import { formatCurrency } from '@/lib/iso6346';
import { RUST_LIMIT } from '@/lib/rust';
import { reviewTotals } from '@/lib/damage-review';
import { ContainerMark, PageHeader, btn, panel } from '@/components/ui';

const DEPLOYMENT_MODES: { mode: DeploymentMode; desc: string }[] = [
  { mode: 'Hybrid Edge-Cloud', desc: 'Scans are analysed at the gate and copied to the cloud whenever the connection is up.' },
  { mode: 'On-Premises', desc: 'Everything stays on servers inside the terminal. Nothing leaves the site.' },
  { mode: 'Cloud', desc: 'All sites send scans to one central system for analysis and storage.' },
];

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

export default function SyncAndRatesPage() {
  const {
    deploymentMode,
    setDeploymentMode,
    inspections,
    retrySyncInspection,
    integrations,
    toggleIntegration,
    triggerIntegrationTest,
    rateCard,
    updateRatePerCm2,
    updateMeasureRules,
    updateRustLimit,
    activeInspection,
    getInspectionTotals,
  } = useScanner();

  const [lastPayload, setLastPayload] = useState<{ target: string; body: string } | null>(null);
  const synced = inspections.filter((i) => i.syncStatus === 'Synced').length;

  const rustScanned = inspections.filter((i) => i.status !== 'Approved' && Object.values(i.captures).some((c) => c.rustScan));
  const panelsOver = rustScanned.reduce((n, i) => n + Object.values(i.captures).flatMap((c) => c.rustScan?.panels ?? []).filter((p) => p.over).length, 0);
  const charged = rustScanned.reduce((n, i) => n + reviewTotals(i, rateCard).billableCost, 0);

  const handleTestWebhook = (id: string, systemName: string) => {
    triggerIntegrationTest(id);
    const totals = getInspectionTotals(activeInspection);
    const sample = {
      event: 'inspection.completed',
      target: systemName,
      timestamp: new Date().toISOString(),
      data: {
        reportNumber: activeInspection.reportNumber,
        containerId: activeInspection.containerId,
        isoCode: activeInspection.isoCode,
        stage: activeInspection.stage,
        trailerPlate: activeInspection.trailerPlate,
        sealStatus: activeInspection.sealStatus,
        riskLevel: activeInspection.riskLevel,
        totalDamageAreaCm2: Number(totals.totalAreaCm2.toFixed(2)),
        estimatedRepairCost: formatCurrency(totals.totalCost, rateCard.currency),
      },
    };
    setLastPayload({ target: systemName, body: JSON.stringify(sample, null, 2) });
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Sync & rates" description="Where scans are processed, which ones still need to reach the port and warehouse systems, and the repair prices used for estimates." />

      <section>
        <h2 className="font-display text-xl font-semibold mb-3">Where scans are processed</h2>
        <div role="radiogroup" className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {DEPLOYMENT_MODES.map((item) => {
            const active = deploymentMode === item.mode;
            return (
              <button
                key={item.mode}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setDeploymentMode(item.mode)}
                className={`text-left rounded-[10px] p-4 bg-paper border-2 transition-colors ${active ? 'border-harbor' : 'border-transparent ring-1 ring-line hover:ring-line-strong'}`}
              >
                <span className="flex items-center gap-2.5">
                  <span className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${active ? 'border-harbor' : 'border-line-strong'}`}>
                    {active && <span className="w-2 h-2 rounded-full bg-harbor" />}
                  </span>
                  <span className={`font-semibold ${active ? 'text-harbor' : 'text-ink'}`}>{item.mode}</span>
                </span>
                <span className="mt-1.5 block text-sm text-ink-2 leading-relaxed">{item.desc}</span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <section className={`xl:col-span-7 ${panel} overflow-hidden`}>
          <div className="px-4 py-3 flex items-center justify-between border-b border-line">
            <h2 className="font-display text-xl font-semibold">Sync queue</h2>
            <span className="text-sm text-ink-2">
              <strong className="text-ink">{synced}</strong> of {inspections.length} sent
            </span>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-ink-3 text-left border-b border-line">
                <th className="py-2 px-4 font-medium">Container</th>
                <th className="py-2 px-3 font-medium">Port system</th>
                <th className="py-2 px-3 font-medium">Warehouse</th>
                <th className="py-2 px-4"><span className="sr-only">Action</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {inspections.map((item) => (
                <tr key={item.id}>
                  <td className="py-2.5 px-4">
                    <ContainerMark id={item.containerId} size="sm" />
                    <div className="text-xs text-ink-3">{item.reportNumber}</div>
                  </td>
                  <td className={`py-2.5 px-3 ${item.pmsSynced ? 'text-ink-2' : 'text-signal-700 font-medium'}`}>{item.pmsSynced ? 'Sent' : 'Waiting'}</td>
                  <td className={`py-2.5 px-3 ${item.wmsSynced ? 'text-ink-2' : 'text-signal-700 font-medium'}`}>{item.wmsSynced ? 'Sent' : 'Waiting'}</td>
                  <td className="py-2.5 px-4 text-right">
                    {item.syncStatus !== 'Synced' ? (
                      <button type="button" onClick={() => retrySyncInspection(item.id)} className={btn.ghost}>
                        <RefreshCw className="w-4 h-4" />
                        Send now
                      </button>
                    ) : (
                      <span className="text-ok text-sm">Up to date</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className={`xl:col-span-5 ${panel} overflow-hidden self-start`}>
          <div className="px-4 py-3 border-b border-line">
            <h2 className="font-display text-xl font-semibold">Repair rate card</h2>
            <p className="text-sm text-ink-3">Rupiah per cm² of damage, multiplied by how bad it is: light 0.75, minor 1, moderate 1.45, major 2.1. Scratches with a length and dents with a measured depth use the lists below.</p>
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
      </div>

      <section id="rust-limit" className={`${panel} p-4 scroll-mt-24`}>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <label htmlFor="rust-limit-slider" className="font-display text-xl font-semibold">Rust limit per panel</label>
          <output htmlFor="rust-limit-slider" className="font-display text-2xl font-semibold text-harbor tabular-nums">{rateCard.rustLimitPct}%</output>
        </div>
        <p className="text-sm text-ink-2 max-w-3xl">
          Each side is cut into 4 panels. A panel with more rust than this is billed for its whole area, if the rust is new since entry.
        </p>
        <input
          id="rust-limit-slider"
          type="range"
          min={RUST_LIMIT.min}
          max={RUST_LIMIT.max}
          step={1}
          value={rateCard.rustLimitPct}
          onChange={(e) => updateRustLimit(Number(e.target.value))}
          aria-valuetext={`${rateCard.rustLimitPct} percent`}
          className="mt-3 w-full accent-harbor cursor-pointer"
        />
        <div className="flex justify-between text-xs text-ink-3">
          <span>{RUST_LIMIT.min}%, stricter</span>
          <span>{RUST_LIMIT.max}%, looser</span>
        </div>
        <div className="mt-3 rounded-md bg-yard px-3 py-2 text-sm text-ink-2">
          {rustScanned.length === 0 ? (
            'No open inspection has a rust scan yet. The limit applies to the next one.'
          ) : (
            <>
              Across {rustScanned.length} open {rustScanned.length === 1 ? 'inspection' : 'inspections'}:{' '}
              <strong className="text-ink">{panelsOver} {panelsOver === 1 ? 'panel' : 'panels'} over the limit</strong>, all damage charged{' '}
              <strong className="text-ink">{formatCurrency(charged, rateCard.currency)}</strong>.
            </>
          )}{' '}
          Approved inspections do not change.
        </div>
      </section>

      <SizePrices rules={rateCard.measure} onChange={updateMeasureRules} />

      <section>
        <h2 className="font-display text-xl font-semibold mb-3">Connected systems</h2>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {integrations.map((intg) => (
            <article key={intg.id} className={`${panel} p-4 flex flex-col gap-3`}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-harbor">{intg.systemType}</div>
                  <h3 className="font-semibold text-ink">{intg.name}</h3>
                </div>
                <label className="inline-flex items-center gap-2 text-sm text-ink-2 cursor-pointer">
                  <input type="checkbox" checked={intg.enabled} onChange={() => toggleIntegration(intg.id)} className="w-4 h-4 accent-harbor" />
                  {intg.enabled ? 'On' : 'Off'}
                </label>
              </div>
              <code className="block px-2.5 py-1.5 rounded bg-yard text-xs text-ink-2 break-all font-mono">{intg.url}</code>
              <div className="text-sm text-ink-2">Sends: {intg.events.join(', ')}</div>
              <div className="mt-auto pt-3 border-t border-line flex items-center justify-between gap-2">
                <span className="text-xs text-ink-3">
                  Last sent {intg.lastDelivery}
                  <span className={intg.lastStatus < 300 ? 'text-ok' : 'text-stop'}>, {intg.lastStatus < 300 ? 'delivered' : `failed (${intg.lastStatus})`}</span>
                </span>
                <button type="button" onClick={() => handleTestWebhook(intg.id, intg.name)} className={btn.ghost}>
                  <Send className="w-4 h-4" />
                  Send test
                </button>
              </div>
            </article>
          ))}
        </div>

        {lastPayload && (
          <div className="mt-4 rounded-[10px] border border-ok/30 bg-ok-50 p-4">
            <div className="text-sm font-semibold text-ok mb-2">Test sent to {lastPayload.target}. It answered 200 OK with this payload:</div>
            <pre className="text-xs text-ink overflow-x-auto font-mono">{lastPayload.body}</pre>
          </div>
        )}
      </section>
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