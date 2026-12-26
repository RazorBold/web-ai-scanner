'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { useScanner } from '@/context/ScannerContext';
import { Box, ContainerMark, NoScans, PageHeader, RiskChip, btn } from '@/components/ui';
import { useSession } from '@/lib/auth';
import { formatCurrency } from '@/lib/iso6346';
import { approvalQueue } from '@/lib/pairing';
import { InspectionRecord } from '@/types/cdd';

export default function ApprovalsPage() {
  const router = useRouter();
  const session = useSession();
  const { inspections, loadState, setActiveInspectionId, getInspectionTotals, rateCardOf } = useScanner();
  if (inspections.length === 0) return <NoScans state={loadState} />;

  const supervisor = Boolean(session?.supervisor);
  const { waiting, flagged } = approvalQueue(inspections, session);
  const open = (id: string) => {
    setActiveInspectionId(id);
    router.push('/');
  };

  const table = (scans: InspectionRecord[], action: string) => (
    <div className="relative overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="text-ink-3 border-b border-line">
            <th className="py-2.5 px-4 font-medium">Container</th>
            <th className="py-2.5 px-3 font-medium">Scanned</th>
            <th className="py-2.5 px-3 font-medium">Risk</th>
            <th className="py-2.5 px-3 font-medium text-right">Damage</th>
            <th className="py-2.5 px-3 font-medium text-right">Repair estimate</th>
            <th className="py-2.5 px-4"><span className="sr-only">Open</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {scans.map((scan) => {
            const totals = getInspectionTotals(scan);
            return (
              <tr key={scan.id} className="hover:bg-yard/70">
                <td className="py-3 px-4 whitespace-nowrap">
                  <button type="button" onClick={() => open(scan.id)} className="text-left hover:text-harbor">
                    <ContainerMark id={scan.containerId} size="sm" />
                  </button>
                  <div className="text-xs text-ink-3">{scan.stage}</div>
                </td>
                <td className="py-3 px-3 whitespace-nowrap">
                  <div>{scan.surveyDate}</div>
                  <div className="text-xs text-ink-3">by {scan.capturedBy}</div>
                  {scan.status === 'Flagged' && (
                    <div className="text-xs text-stop">Flagged by {scan.reviewedBy}, {scan.reviewedAt}</div>
                  )}
                </td>
                <td className="py-3 px-3"><RiskChip risk={scan.riskLevel} short /></td>
                <td className="py-3 px-3 text-right whitespace-nowrap">
                  {totals.totalDefects === 0 ? 'None found' : `${totals.totalDefects} finding${totals.totalDefects === 1 ? '' : 's'}`}
                  {totals.newDefectsCount > 0 && <div className="text-xs text-signal-700">{totals.newDefectsCount} new</div>}
                </td>
                <td className="py-3 px-3 text-right font-semibold whitespace-nowrap">
                  {formatCurrency(totals.totalCost, rateCardOf(scan).currency)}
                </td>
                <td className="py-3 px-4 text-right">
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
            ? 'Scans that need your decision, oldest first. Open one to check the photos, then approve or flag it.'
            : 'Your scans and those from the CCTV that a supervisor has not approved yet, oldest first.'
        }
      />
      <Box title={`Waiting for approval (${waiting.length})`} bodyClassName="p-0">
        {waiting.length > 0 ? table(waiting, supervisor ? 'Review' : 'Open') : (
          <p className="px-4 py-10 text-center text-sm text-ink-2">
            {supervisor ? 'Every scan has been decided. New ones show up here by themselves.' : 'None of your scans are waiting.'}
          </p>
        )}
      </Box>
      {flagged.length > 0 && (
        <Box title={`Flagged, needs correcting (${flagged.length})`} bodyClassName="p-0">
          {table(flagged, supervisor ? 'Review' : 'Correct')}
        </Box>
      )}
    </div>
  );
}
