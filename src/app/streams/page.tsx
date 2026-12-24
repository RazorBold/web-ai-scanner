'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useScanner } from '@/context/ScannerContext';
import { ImageFrame } from '@/components/ImageFrame';
import { SIDES } from '@/lib/damage-review';
import { ContainerMark, NoScans, PageHeader, RiskChip, StatusTag, btn, panel } from '@/components/ui';

const SIDE_LABEL = { LEFT: 'Left side', TOP: 'Roof', RIGHT: 'Right side', REAR: 'Rear end' };

export default function CctvPage() {
  const router = useRouter();
  const { inspections, loadState, setActiveInspectionId } = useScanner();
  const scans = inspections.filter((i) => i.source === 'Gate CCTV').slice(0, 10);

  const open = (id: string) => {
    setActiveInspectionId(id);
    router.push('/');
  };

  return (
    <div className="space-y-5">
      <PageHeader title="CCTV" description="Containers scanned by the gate CCTV, newest first. New scans appear here by themselves." />
      {loadState === 'loading' && <NoScans state="loading" />}
      {loadState !== 'loading' && scans.length === 0 && (
        <div className={`${panel} px-6 py-14 text-center`}>
          <p className="font-display text-xl font-semibold text-ink">No CCTV scans yet</p>
          <p className="mt-1 mb-5 text-sm text-ink-2">The gate CCTV is not connected yet. Until then, add container photos by hand.</p>
          <Link href="/scan" className={btn.primary}>Upload photos</Link>
        </div>
      )}
      {scans.map((scan) => (
        <section key={scan.id} className={`${panel} p-4 space-y-3 fade-in`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <ContainerMark id={scan.containerId} size="md" />
              <span className="text-sm text-ink-2">{scan.stage}, {scan.gateName}, {scan.surveyDate}</span>
            </div>
            <div className="flex items-center gap-3">
              <RiskChip risk={scan.riskLevel} />
              <StatusTag status={scan.status} />
              <button type="button" onClick={() => open(scan.id)} className={btn.secondary}>Open scan</button>
            </div>
          </div>
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
            {SIDES.filter((side) => scan.captures[side].imageUrl).map((side) => (
              <figure key={side} className="min-w-0 space-y-1">
                <ImageFrame src={scan.captures[side].imageUrl} alt={SIDE_LABEL[side]} maxRatio={16 / 9} width={scan.captures[side].width} height={scan.captures[side].height} />
                <figcaption className="text-sm text-ink-3">{SIDE_LABEL[side]}, {scan.captures[side].defects.length} {scan.captures[side].defects.length === 1 ? 'finding' : 'findings'}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
