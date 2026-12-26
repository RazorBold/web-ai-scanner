'use client';

import Link from 'next/link';
import { useScanner } from '@/context/ScannerContext';
import { Box, Chip, DataRow, Notice, PageHeader, Stat, btn, table } from '@/components/ui';
import { Figures, WhenLoaded } from '@/components/dashboard/parts';
import { useSession } from '@/lib/auth';
import { formatCurrency } from '@/lib/iso6346';
import type { DefectType } from '@/types/cdd';

const PRICES: [DefectType, string][] = [['DENT', 'Dent'], ['RUST', 'Rust'], ['SCRATCH', 'Scratch'], ['CRACK', 'Crack'], ['HOLE', 'Hole'], ['STAIN', 'Stain']];
const date = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

/** The admin's work: the prices, and whether the system is running. Not the scans themselves. */
export function AdminDashboard() {
  const { inspections, rates, cameras, cameraAlerts, loadState } = useScanner();
  const active = rates?.versions.find((v) => v.active);
  const history = [...(rates?.versions ?? [])].sort((a, b) => b.revision - a.revision).slice(0, 5);
  const live = cameras?.cameras.filter((c) => c.online).length ?? 0;
  const gate = useSession()?.roles.some((r) => r !== 'Admin');
  const connected = loadState === 'ready';

  const problems = [
    active && !active.card.official && 'The estimates use example prices. Fill in the depot tariff and mark it as official before anyone is charged.',
    cameras?.connected && !cameras.scanning && 'Automatic scanning is off, so containers that pass are not saved.',
    ...cameraAlerts.map((p) => `${p.title}. ${p.detail}`),
  ].filter((p): p is string => Boolean(p));

  return (
    <div className="space-y-5">
      <PageHeader title="Admin dashboard" description="The repair prices, and whether the system is running.">
        <Link href="/sync" className={btn.primary}>Change prices</Link>
      </PageHeader>
      <WhenLoaded>
        <Figures>
          <Stat label="Database" tone={connected ? 'text-ok' : 'text-stop'}>{connected ? 'Connected' : 'Not reachable'}</Stat>
          <Stat label="Cameras live">{cameras?.connected ? `${live} of ${cameras.cameras.length}` : gate ? 'Unknown' : 'No access'}</Stat>
          <Stat label="Prices in use" tone={active?.card.official ? 'text-ok' : 'text-signal-700'}>{active ? (active.card.official ? 'Depot tariff' : 'Example prices') : 'Unknown'}</Stat>
          <Stat label="Scans loaded, newest 200">{inspections.length}</Stat>
        </Figures>

        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
          <div className="space-y-4">
            <Box title={`Needs your attention (${problems.length})`}>
              {problems.length === 0
                ? <p className="py-4 text-center text-sm text-ink-2">Nothing needs your attention.</p>
                : <div className="space-y-2">{problems.map((p) => <Notice key={p}>{p}</Notice>)}</div>}
            </Box>
            <Box title="Price changes" bodyClassName="p-0" action={<Link href="/sync" className={btn.ghost}>Repair rates</Link>}>
              <div className={table.wrap}>
                <table className={table.base}>
                  <thead className={table.head}><tr><th>Version</th><th>In use since</th><th>Set by</th><th>Prices</th></tr></thead>
                  <tbody className={table.body}>
                    {history.map((v) => (
                      <tr key={v.id}>
                        <td className="whitespace-nowrap font-semibold">{v.revision} {v.active && <Chip tone="ok">In use</Chip>}</td>
                        <td className="whitespace-nowrap">{date(v.since)}</td>
                        <td>{v.by}</td>
                        <td>{v.card.official ? 'Depot tariff' : 'Example prices'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Box>
          </div>
          <div className="space-y-4">
            <Box title="Price per cm²" action={active && <Chip tone={active.card.official ? 'ok' : 'warn'}>Version {active.revision}</Chip>}>
              <dl>
                {active && PRICES.map(([type, label]) => (
                  <DataRow key={type} label={label} strong>{formatCurrency(active.card.ratesPerCm2Idr[type], active.card.currency)}</DataRow>
                ))}
              </dl>
            </Box>
            <Box title="Accounts" action={<Chip tone="idle">On the server only</Chip>}>
              <p className="text-sm text-ink-2">There is no page for accounts yet. Operators and supervisors are added with a script on the server.</p>
            </Box>
          </div>
        </div>
      </WhenLoaded>
    </div>
  );
}
