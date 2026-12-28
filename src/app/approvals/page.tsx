'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { useScanner } from '@/context/ScannerContext';
import { Box, ContainerMark, Loading, NoScans, Notice, PageHeader, RiskChip, btn, table } from '@/components/ui';
import { useSession } from '@/lib/auth';
import { formatCurrency } from '@/lib/iso6346';
import { approvalQueue } from '@/lib/pairing';
import { InspectionRecord } from '@/types/cdd';

export default function ApprovalsPage() {
  const router = useRouter();
  const session = useSession();
  const { inspections, loadState, setActiveInspectionId, getInspectionTotals, rateCardOf } = useScanner();
  if (session === undefined) return <Loading label="Loading approvals" />;
  const supervisor = Boolean(session?.supervisor);
  if (!supervisor && !session?.roles.includes('Admin')) {
    return <Notice tone="info">Only a supervisor or an admin can open approvals. Scans you have to correct are on your dashboard.</Notice>;
  }
  if (inspections.length === 0) return <NoScans state={loadState} />;

  // An admin who is not a supervisor sees the same list, but cannot decide.
  const { waiting, flagged } = approvalQueue(inspections, { id: session?.id ?? '', supervisor: true });
  const open = (id: string) => {
    setActiveInspectionId(id);
    router.push('/inspection');
  };

  const list = (scans: InspectionRecord[], action: string) => (
    <div className={table.wrap}>
      <table className={table.base}>
        <thead className={table.head}>
          <tr>
            <th>Container</th>
            <th>Scanned</th>
            <th>Risk</th>
            <th className="text-right">Damage</th>
            <th className="text-right">Repair estimate</th>
            <th><span className="sr-only">Open</span></th>
          </tr>
        </thead>
        <tbody className={table.body}>
          {scans.map((scan) => {
            const totals = getInspectionTotals(scan);
            return (
              <tr key={scan.id}>
                <td className="whitespace-nowrap">
                  <button type="button" onClick={() => open(scan.id)} className="text-left hover:text-harbor">
                    <ContainerMark id={scan.containerId} size="sm" />
                  </button>
                  <div className="text-xs text-ink-3">{scan.stage}</div>
                </td>
                <td className="whitespace-nowrap">
                  <div>{scan.surveyDate}</div>
                  <div className="text-xs text-ink-3">by {scan.capturedBy}</div>
                  {scan.status === 'Flagged' && (
                    <div className="text-xs text-stop">Flagged by {scan.reviewedBy}, {scan.reviewedAt}</div>
                  )}
                </td>
                <td><RiskChip risk={scan.riskLevel} short /></td>
                <td className="text-right whitespace-nowrap">
                  {totals.totalDefects === 0 ? 'None found' : `${totals.totalDefects} finding${totals.totalDefects === 1 ? '' : 's'}`}
                  {totals.newDefectsCount > 0 && <div className="text-xs text-signal-700">{totals.newDefectsCount} new</div>}
                </td>
                <td className="text-right font-semibold whitespace-nowrap">
                  {formatCurrency(totals.totalCost, rateCardOf(scan).currency)}
                </td>
                <td className="text-right">
                  <button type="button" onClick={() => open(scan.id)} aria-label={`${action} ${scan.containerId}, ${scan.surveyDate}`} className={btn.secondary}>
                    {action}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Approvals"
        description={
          supervisor
            ? 'Scans that need your decision, newest first. Open one to check the photos, then approve or flag it.'
            : 'Scans that a supervisor has not approved yet, newest first. Only a supervisor can approve or flag them.'
        }
      />
      <Box title={`Waiting for approval (${waiting.length})`} bodyClassName="p-0">
        {waiting.length > 0 ? list(waiting, supervisor ? 'Review' : 'Open') : (
          <p className="px-4 py-10 text-center text-sm text-ink-2">
            Every scan has been decided. New ones show up here by themselves.
          </p>
        )}
      </Box>
      {flagged.length > 0 && (
        <Box title={`Flagged, needs correcting (${flagged.length})`} bodyClassName="p-0">
          {list(flagged, supervisor ? 'Review' : 'Open')}
        </Box>
      )}
    </div>
  );
}
