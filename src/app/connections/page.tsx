'use client';

import Link from 'next/link';
import { useScanner } from '@/context/ScannerContext';
import { Box, Chip, DataRow, PageHeader, btn, type Tone } from '@/components/ui';

const DATA: Record<ReturnType<typeof useScanner>['loadState'], { tone: Tone; label: string }> = {
  loading: { tone: 'idle', label: 'Connecting' },
  ready: { tone: 'ok', label: 'Connected' },
  error: { tone: 'stop', label: 'Not reachable' },
  ended: { tone: 'warn', label: 'Signed out' },
};

/** Which parts are connected right now, and which prices are in use. Only what the app really knows. */
export default function SyncPage() {
  const { loadState, inspections, saving, cameras, rates, unreadMessages } = useScanner();
  const active = rates?.versions.find((v) => v.active);
  const live = cameras?.cameras.filter((c) => c.online).length ?? 0;
  const known = loadState !== 'loading';

  return (
    <div className="space-y-5">
      <PageHeader title="Sync & rates" description="What is connected right now, and which prices the estimates use." />
      <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Box title="Database" action={<Chip tone={DATA[loadState].tone}>{DATA[loadState].label}</Chip>}>
          <dl>
            <DataRow label="Your changes">{saving ? 'Saving now' : 'All saved'}</DataRow>
            <DataRow label="Scans loaded">{known ? inspections.length : 'Loading'}</DataRow>
            <DataRow label="Unread messages">{known ? unreadMessages : 'Loading'}</DataRow>
          </dl>
          <p className="mt-3 text-sm text-ink-3">New scans, decisions and messages arrive by themselves while a page is open.</p>
        </Box>

        <Box
          title="Gate CCTV"
          action={cameras ? <Chip tone={cameras.connected ? 'ok' : 'stop'}>{cameras.connected ? 'Connected' : 'Offline'}</Chip> : <Chip tone="idle">Unknown</Chip>}
        >
          <dl>
            <DataRow label="Cameras live">{cameras?.connected ? `${live} of ${cameras.cameras.length}` : 'Unknown'}</DataRow>
            <DataRow label="Automatic scanning">{cameras?.connected ? (cameras.scanning ? 'On' : 'Off') : 'Unknown'}</DataRow>
          </dl>
          <Link href="/streams" className={`${btn.secondary} mt-3`}>Open CCTV</Link>
        </Box>

        <Box
          title="Repair rates"
          action={active && <Chip tone={active.card.official ? 'ok' : 'warn'}>{active.card.official ? 'Depot tariff' : 'Example prices'}</Chip>}
        >
          <dl>
            <DataRow label="Version in use">{active ? active.revision : rates ? 'None yet' : 'Loading'}</DataRow>
            {active && (
              <>
                <DataRow label="In use since">{new Date(active.since).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</DataRow>
                <DataRow label="Set by">{active.by}</DataRow>
                <DataRow label="Currency">{active.card.currency}</DataRow>
              </>
            )}
          </dl>
          <Link href="/sync" className={`${btn.secondary} mt-3`}>Open repair rates</Link>
        </Box>

        <Box title="Terminal and depot systems" action={<Chip tone="idle">Not connected yet</Chip>}>
          <p className="text-sm text-ink-2">
            Sending results to a TOS, WMS or PMS is not built yet. Until then, use the printed or PDF survey report.
          </p>
        </Box>
      </div>
    </div>
  );
}
