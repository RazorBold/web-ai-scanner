'use client';

import React, { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight, GitCompare, Search, Trash2 } from 'lucide-react';
import { useScanner } from '@/context/ScannerContext';
import { useSession } from '@/lib/auth';
import { findPreviousScan } from '@/lib/pairing';
import { InspectionStage, ReviewStatus, RiskLevel } from '@/types/cdd';
import { describeIso, formatCurrency } from '@/lib/iso6346';
import { ContainerMark, Loading, NoScans, PageHeader, RiskChip, StatusTag, btn, field, fieldInline, panel, table } from '@/components/ui';

const PAGE_SIZE = 20;

function HistoryContent() {
  const router = useRouter();
  const { inspections, loadState, setActiveInspectionId, getInspectionTotals, rateCardOf, deleteInspection } = useScanner();
  const admin = useSession()?.roles.includes('Admin');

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

  // Halaman diingat bersama saringannya, jadi mengganti saringan selalu mulai dari halaman pertama
  const filterKey = [query, stageFilter, statusFilter, riskFilter].join('|');
  const [paging, setPaging] = useState({ filterKey: '', page: 1 });
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(paging.filterKey === filterKey ? paging.page : 1, pages);
  const first = (page - 1) * PAGE_SIZE;
  const shown = filtered.slice(first, first + PAGE_SIZE);
  const goTo = (next: number) => setPaging({ filterKey, page: next });

  const openInspection = (id: string) => {
    setActiveInspectionId(id);
    router.push('/inspection');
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

        <div className={table.wrap}>
          <table className={table.base}>
            <thead className={table.head}>
              <tr>
                <th>Container</th>
                <th>Report</th>
                <th>Stage</th>
                <th>Trailer</th>
                <th>Risk</th>
                <th className="text-right">Damage</th>
                <th className="text-right">Repair estimate</th>
                <th>Status</th>
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className={table.body}>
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
              {shown.map((item) => {
                const totals = getInspectionTotals(item);
                const hasCompare =
                  Boolean(findPreviousScan(item, inspections)) ||
                  inspections.some((o) => findPreviousScan(o, inspections)?.id === item.id);

                return (
                  <tr key={item.id} className="whitespace-nowrap">
                    <td>
                      <button type="button" onClick={() => openInspection(item.id)} className="text-left hover:text-harbor">
                        <ContainerMark id={item.containerId} size="sm" />
                      </button>
                      <div className="text-xs text-ink-3">{describeIso(item)}</div>
                    </td>
                    <td>
                      <div className="text-ink">{item.reportNumber}</div>
                      <div className="text-xs text-ink-3">{item.surveyDate}</div>
                    </td>
                    <td>
                      <div>{item.stage}</div>
                      <div className="text-xs text-ink-3">{item.source}</div>
                    </td>
                    <td className="font-display font-semibold">{item.trailerPlate}</td>
                    <td><RiskChip risk={item.riskLevel} short /></td>
                    <td className="text-right">
                      <div>{Math.round(totals.totalAreaCm2).toLocaleString('en-US')} cm²</div>
                      <div className="text-xs text-ink-3">
                        {totals.totalDefects} findings
                        {totals.newDefectsCount > 0 && <span className="text-signal-700">, {totals.newDefectsCount} new</span>}
                      </div>
                    </td>
                    <td className="text-right font-semibold">{formatCurrency(totals.totalCost, rateCardOf(item).currency)}</td>
                    <td><StatusTag status={item.status} /></td>
                    <td>
                      <div className="flex items-center justify-end gap-1">
                        {hasCompare && (
                          <Link href={`/compare?id=${item.id}`} className={btn.ghost}>
                            <GitCompare className="w-4 h-4" />
                            Compare
                          </Link>
                        )}
                        <Link href={`/reports?id=${item.id}`} className={btn.ghost}>Report</Link>
                        {admin && (
                          <button
                            type="button"
                            onClick={() => deleteInspection(item.id)}
                            disabled={item.status === 'Approved'}
                            title={item.status === 'Approved' ? 'Approved scans are evidence and cannot be deleted' : undefined}
                            className={`${btn.ghost} disabled:opacity-50 disabled:cursor-not-allowed`}
                          >
                            <Trash2 className="w-4 h-4" />
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {filtered.length > 0 && (
          <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-sm text-ink-2">
            <span className="tabular-nums">Scans {first + 1} to {first + shown.length} of {filtered.length}</span>
            {pages > 1 && (
              <span className="flex items-center gap-2">
                <button type="button" onClick={() => goTo(page - 1)} disabled={page === 1} className={btn.secondary}>
                  <ChevronLeft className="w-4 h-4" />
                  Previous
                </button>
                <span className="tabular-nums">Page {page} of {pages}</span>
                <button type="button" onClick={() => goTo(page + 1)} disabled={page === pages} className={btn.secondary}>
                  Next
                  <ChevronRight className="w-4 h-4" />
                </button>
              </span>
            )}
          </nav>
        )}
      </section>
    </div>
  );
}

export default function HistoryPage() {
  return (
    <Suspense fallback={<Loading label="Loading history" />}>
      <HistoryContent />
    </Suspense>
  );
}
