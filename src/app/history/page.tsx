'use client';

import React, { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { GitCompare, Search } from 'lucide-react';
import { useScanner } from '@/context/ScannerContext';
import { findPreviousScan } from '@/lib/pairing';
import { InspectionStage, ReviewStatus, RiskLevel } from '@/types/cdd';
import { describeIso, formatCurrency } from '@/lib/iso6346';
import { ContainerMark, NoScans, PageHeader, RiskChip, StatusTag, btn, field, fieldInline, panel } from '@/components/ui';

function HistoryContent() {
  const router = useRouter();
  const { inspections, loadState, setActiveInspectionId, getInspectionTotals, rateCard } = useScanner();

  const [query, setQuery] = useState('');
  const [stageFilter, setStageFilter] = useState<'ALL' | InspectionStage>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ReviewStatus>('ALL');
  const [riskFilter, setRiskFilter] = useState<'ALL' | RiskLevel>('ALL');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return inspections.filter((item) => {
      if (stageFilter !== 'ALL' && item.stage !== stageFilter) return false;
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (riskFilter !== 'ALL' && item.riskLevel !== riskFilter) return false;
      if (!q) return true;
      return (
        item.containerId.toLowerCase().includes(q) ||
        item.reportNumber.toLowerCase().includes(q) ||
        item.trailerPlate.toLowerCase().includes(q) ||
        item.gateName.toLowerCase().includes(q)
      );
    });
  }, [inspections, query, stageFilter, statusFilter, riskFilter]);

  const openInspection = (id: string) => {
    setActiveInspectionId(id);
    router.push('/');
  };

  if (inspections.length === 0) return <NoScans state={loadState} />;

  const filtersActive = query || stageFilter !== 'ALL' || statusFilter !== 'ALL' || riskFilter !== 'ALL';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Inspection history"
        description="Find any past scan by container, report number, trailer or gate, and open its survey report."
      />

      <section className={`${panel} overflow-hidden`}>
        <div className="p-4 flex flex-wrap items-center gap-2 border-b border-line">
          <div className="relative flex-1 min-w-60">
            <Search className="w-4 h-4 text-ink-3 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Container, report number, trailer or gate"
              aria-label="Search inspections"
              className={`${field} pl-9`}
            />
          </div>
          <select aria-label="Stage" value={stageFilter} onChange={(e) => setStageFilter(e.target.value as 'ALL' | InspectionStage)} className={`${fieldInline}`}>
            <option value="ALL">Any stage</option>
            <option value="At Entry">At entry</option>
            <option value="At Exit">At exit</option>
            <option value="In Yard">In yard</option>
          </select>
          <select aria-label="Risk" value={riskFilter} onChange={(e) => setRiskFilter(e.target.value as 'ALL' | RiskLevel)} className={`${fieldInline}`}>
            <option value="ALL">Any risk</option>
            <option value="LOW">Low</option>
            <option value="MEDIUM">Medium</option>
            <option value="HIGH">High</option>
            <option value="CRITICAL">Critical</option>
          </select>
          <select aria-label="Review status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ReviewStatus)} className={`${fieldInline}`}>
            <option value="ALL">Any status</option>
            <option value="To Be Reviewed">Needs review</option>
            <option value="Approved">Approved</option>
            <option value="Flagged">Flagged</option>
          </select>
          <span className="ml-auto text-sm text-ink-3">
            {filtered.length} of {inspections.length}
          </span>
        </div>

        <div className="relative overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-ink-3 border-b border-line">
                <th className="py-2.5 px-4 font-medium">Container</th>
                <th className="py-2.5 px-3 font-medium">Report</th>
                <th className="py-2.5 px-3 font-medium">Stage</th>
                <th className="py-2.5 px-3 font-medium">Trailer</th>
                <th className="py-2.5 px-3 font-medium">Risk</th>
                <th className="py-2.5 px-3 font-medium text-right">Damage</th>
                <th className="py-2.5 px-3 font-medium text-right">Repair estimate</th>
                <th className="py-2.5 px-3 font-medium">Status</th>
                <th className="py-2.5 px-4"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-ink-2">
                    No inspections match.{' '}
                    {filtersActive && (
                      <button
                        type="button"
                        className="text-harbor font-semibold hover:underline"
                        onClick={() => {
                          setQuery('');
                          setStageFilter('ALL');
                          setStatusFilter('ALL');
                          setRiskFilter('ALL');
                        }}
                      >
                        Clear filters
                      </button>
                    )}
                  </td>
                </tr>
              )}
              {filtered.map((item) => {
                const totals = getInspectionTotals(item);
                const hasCompare =
                  Boolean(findPreviousScan(item, inspections)) ||
                  inspections.some((o) => findPreviousScan(o, inspections)?.id === item.id);

                return (
                  <tr key={item.id} className="hover:bg-yard/70">
                    <td className="py-3 px-4">
                      <button type="button" onClick={() => openInspection(item.id)} className="text-left hover:text-harbor">
                        <ContainerMark id={item.containerId} size="sm" />
                      </button>
                      <div className="text-xs text-ink-3">{describeIso(item)}</div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="text-ink">{item.reportNumber}</div>
                      <div className="text-xs text-ink-3">{item.surveyDate}</div>
                    </td>
                    <td className="py-3 px-3">
                      <div>{item.stage}</div>
                      <div className="text-xs text-ink-3">{item.source}</div>
                    </td>
                    <td className="py-3 px-3 font-display font-semibold">{item.trailerPlate}</td>
                    <td className="py-3 px-3"><RiskChip risk={item.riskLevel} short /></td>
                    <td className="py-3 px-3 text-right">
                      <div>{Math.round(totals.totalAreaCm2).toLocaleString('en-US')} cm²</div>
                      <div className="text-xs text-ink-3">
                        {totals.totalDefects} findings
                        {totals.newDefectsCount > 0 && <span className="text-signal-700">, {totals.newDefectsCount} new</span>}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-semibold">{formatCurrency(totals.totalCost, rateCard.currency)}</td>
                    <td className="py-3 px-3"><StatusTag status={item.status} /></td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        {hasCompare && (
                          <Link href={`/compare?id=${item.id}`} className={btn.ghost}>
                            <GitCompare className="w-4 h-4" />
                            Compare
                          </Link>
                        )}
                        <Link href={`/reports?id=${item.id}`} className={btn.ghost}>Report</Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export default function HistoryPage() {
  return (
    <Suspense fallback={<p className="p-6 text-ink-3">Loading history…</p>}>
      <HistoryContent />
    </Suspense>
  );
}
