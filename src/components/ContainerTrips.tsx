'use client';

import { useMemo, useState } from 'react';
import type { InspectionRecord } from '@/types/cdd';
import { Box, Chip, ContainerMark, Tabs, btn, table, type Tone } from '@/components/ui';
import { compareCondition } from '@/lib/locking-bars';
import { containerTrips, type ContainerTrip } from '@/lib/pairing';

type Shown = 'ALL' | 'OUT' | 'BACK';

const VERDICT = {
  worse: { tone: 'stop', label: 'More damage' },
  same: { tone: 'ok', label: 'No new damage' },
  check: { tone: 'warn', label: 'Needs your check' },
} as const satisfies Record<string, { tone: Tone; label: string }>;

function Verdict({ trip }: { trip: ContainerTrip }) {
  if (trip.out) return <Chip tone="idle">Still out</Chip>;
  if (!trip.exit) return <Chip tone="warn">No exit scan</Chip>;
  const { tone, label } = VERDICT[compareCondition(trip.exit, trip.last).level];
  return <Chip tone={tone}>{label}</Chip>;
}

/** Every container by its own number: when it left, when it came back, and whether damage was added. */
export function ContainerTrips({ inspections, selected, onOpen }: {
  inspections: InspectionRecord[];
  selected: string;
  onOpen: (scanId: string) => void;
}) {
  const [shown, setShown] = useState<Shown>('ALL');
  const { trips, skipped } = useMemo(() => containerTrips(inspections), [inspections]);
  const out = trips.filter((t) => t.out);
  const back = trips.filter((t) => !t.out);
  const rows = { ALL: trips, OUT: out, BACK: back }[shown];

  return (
    <Box
      title="Containers"
      bodyClassName="p-0"
      action={
        <Tabs
          label="Containers to show"
          value={shown}
          onChange={setShown}
          items={[
            { id: 'ALL', label: `All ${trips.length}` },
            { id: 'OUT', label: `Still out ${out.length}` },
            { id: 'BACK', label: `Back ${back.length}` },
          ]}
        />
      }
    >
      {rows.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-ink-2">
          {shown === 'OUT' ? 'No container is out.' : shown === 'BACK' ? 'No container has come back yet.' : 'No entry or exit scan with a correct container number yet.'}
        </p>
      ) : (
        <div className={`${table.wrap} max-h-80 overflow-y-auto`}>
          <table className={table.base}>
            <thead className={table.head}>
              <tr><th>Container</th><th>Result</th><th>Left (at exit)</th><th>Came back (at entry)</th><th><span className="sr-only">Actions</span></th></tr>
            </thead>
            <tbody className={table.body}>
              {rows.map((t) => (
                <tr key={t.last.id} aria-current={t.last.id === selected || undefined} className={t.last.id === selected ? 'bg-harbor-50' : ''}>
                  <td><ContainerMark id={t.last.containerId} size="sm" /></td>
                  <td><Verdict trip={t} /></td>
                  <td className="whitespace-nowrap">{t.exit?.surveyDate ?? 'Not scanned'}</td>
                  <td className="whitespace-nowrap">{t.out ? 'Not yet' : t.last.surveyDate}</td>
                  <td className="text-right">
                    <button type="button" onClick={() => onOpen(t.last.id)} aria-label={`Open ${t.last.containerId}`} className={btn.secondary}>Open</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {skipped > 0 && (
        <p className="border-t border-line px-4 py-2.5 text-sm text-ink-2">
          {skipped} {skipped === 1 ? 'scan is' : 'scans are'} not listed because the container number is missing or its check digit does not match. Correct the number and it is matched by itself.
        </p>
      )}
    </Box>
  );
}
