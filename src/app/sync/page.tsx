'use client';

import React, { useState } from 'react';
import { RefreshCw, Send } from 'lucide-react';
import { useScanner } from '@/context/ScannerContext';
import { DefectType, DeploymentMode } from '@/types/cdd';
import { formatCurrency } from '@/lib/iso6346';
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
    activeInspection,
    getInspectionTotals,
  } = useScanner();

  const [lastPayload, setLastPayload] = useState<{ target: string; body: string } | null>(null);
  const synced = inspections.filter((i) => i.syncStatus === 'Synced').length;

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
            <p className="text-sm text-ink-3">Prices in rupiah per cm² of damage. Estimates are shown in {rateCard.currency}.</p>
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
