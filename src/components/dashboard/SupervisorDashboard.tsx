'use client';

import { useScanner } from '@/context/ScannerContext';
import { Box, DataRow, PageHeader, Stat } from '@/components/ui';
import { Figures, GateCameras, TaskList, WhenLoaded, isToday, type Task } from '@/components/dashboard/parts';
import { useSession } from '@/lib/auth';
import { formatCurrency } from '@/lib/iso6346';
import { approvalQueue } from '@/lib/pairing';
import type { InspectionRecord } from '@/types/cdd';

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** The supervisor's work: decide on scans, and see which containers came back worse. */
export function SupervisorDashboard() {
  const session = useSession();
  const { inspections, getInspectionTotals, rateCardOf } = useScanner();
  const { waiting, unread, flagged } = approvalQueue(inspections, session);
  const open = [...waiting, ...flagged];
  const highRisk = open.filter((s) => s.riskLevel === 'HIGH' || s.riskLevel === 'CRITICAL').length;
  const worse = open.filter((s) => getInspectionTotals(s).newDefectsCount > 0);
  const decided = inspections.filter((s) => s.status === 'Approved' && s.reviewedOn && isToday(s.reviewedOn));

  // Mata uang yang berbeda tidak boleh dijumlahkan
  const currencies = new Set(open.map((s) => rateCardOf(s).currency));
  const total = open.reduce((sum, s) => sum + getInspectionTotals(s).totalCost, 0);
  const money = (s: InspectionRecord) => formatCurrency(getInspectionTotals(s).totalCost, rateCardOf(s).currency);

  const decide: Task[] = waiting.map((scan) => {
    if (unread.includes(scan)) return { scan, why: <span className="text-signal-700">The container number is not right yet, so it cannot be approved.</span> };
    const t = getInspectionTotals(scan);
    return { scan, why: t.totalDefects === 0 ? 'No damage found.' : `${plural(t.totalDefects, 'finding')}, ${money(scan)}` };
  });

  return (
    <div className="space-y-5">
      <PageHeader title="Supervisor dashboard" description="Decide on the scans that are waiting, oldest first. An approved scan is locked." />
      <WhenLoaded>
        <Figures>
          <Stat label="Waiting for your decision" tone={waiting.length ? 'text-harbor' : 'text-ok'}>{waiting.length}</Stat>
          <Stat label="High risk, not approved" tone={highRisk ? 'text-signal-700' : 'text-ink'}>{highRisk}</Stat>
          <Stat label="Came back with new damage" tone={worse.length ? 'text-signal-700' : 'text-ink'}>{worse.length}</Stat>
          <Stat label="Repair estimate, not approved">
            {currencies.size > 1 ? 'Mixed currencies' : formatCurrency(total, [...currencies][0] ?? 'IDR')}
          </Stat>
        </Figures>
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="space-y-4">
            <TaskList primary title="Decide next" tasks={decide} action="Review" empty="Every scan has been decided. New ones show up here by themselves." more={{ href: '/approvals', label: 'Approvals' }} />
            <TaskList
              title="Came back with new damage"
              to="compare"
              tasks={worse.map((scan) => ({ scan, why: `${plural(getInspectionTotals(scan).newDefectsCount, 'new finding')} since the earlier scan. Decide who pays.` }))}
              action="Compare"
              empty="No container that is waiting has new damage."
              more={{ href: '/compare', label: 'Entry vs exit' }}
            />
          </div>
          <div className="space-y-4">
            <Box title="Decisions">
              <dl>
                <DataRow label="Approved today">{decided.length}</DataRow>
                <DataRow label="Of those, by you">{decided.filter((s) => s.reviewedBy === session?.name).length}</DataRow>
                <DataRow label="Flagged, being corrected">{flagged.length}</DataRow>
              </dl>
            </Box>
            <GateCameras />
          </div>
        </div>
      </WhenLoaded>
    </div>
  );
}
