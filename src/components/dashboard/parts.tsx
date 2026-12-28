'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { useScanner } from '@/context/ScannerContext';
import { Box, Chip, ContainerMark, Loading, RiskChip, btn, panel, type Tone } from '@/components/ui';
import { CAMERAS, type CameraInfo } from '@/lib/cameras';
import type { InspectionRecord } from '@/types/cdd';

/** Selama belum dimuat, angka 0 akan salah dibaca sebagai "tidak ada pekerjaan". */
export function WhenLoaded({ children }: { children: React.ReactNode }) {
  const { loadState, inspections } = useScanner();
  if (loadState === 'loading') return <Loading label="Loading your dashboard" />;
  if (loadState !== 'ready' && inspections.length === 0) return null; // The shell already shows the error.
  return <>{children}</>;
}

/** The numbers at the top of a dashboard. The first one is the work itself, so it stands out. */
export function Figures({ children }: { children: React.ReactNode }) {
  return <div className={`${panel} grid grid-cols-2 gap-x-6 gap-y-5 p-4 md:p-5 lg:grid-cols-4`}>{children}</div>;
}

export interface Task {
  scan: InspectionRecord;
  /** Why this scan is in the list. */
  why: React.ReactNode;
}

const SHOWN = 6;

/** Scans to act on. The button opens the scan where the work is done. */
export function TaskList({ title, tasks, action, empty, primary = false, to = 'inspection', more }: {
  title: string;
  tasks: Task[];
  action: string;
  empty: string;
  /** The list this person came for. */
  primary?: boolean;
  to?: 'inspection' | 'compare';
  /** Where the complete list is. Without it, everything is shown here. */
  more?: { href: string; label: string };
}) {
  const router = useRouter();
  const { setActiveInspectionId } = useScanner();
  const open = (id: string) => {
    setActiveInspectionId(id);
    router.push(to === 'compare' ? `/compare?id=${id}` : '/inspection');
  };
  return (
    <Box
      title={`${title} (${tasks.length})`}
      bodyClassName="p-0"
      action={more && <Link href={more.href} className={btn.ghost}>{more.label}<ArrowRight className="h-4 w-4" /></Link>}
    >
      {tasks.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-ink-2">{empty}</p>
      ) : (
        <ul className="divide-y divide-line">
          {tasks.slice(0, more ? SHOWN : undefined).map(({ scan, why }, i) => (
            <li key={scan.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <div className="w-44 shrink-0">
                <ContainerMark id={scan.containerId} size="sm" />
                <div className="text-xs text-ink-3">{scan.stage}, {scan.surveyDate}</div>
              </div>
              <div className="min-w-40 flex-1 text-sm text-ink-2">{why}</div>
              <RiskChip risk={scan.riskLevel} short />
              <button
                type="button"
                onClick={() => open(scan.id)}
                aria-label={`${action} ${scan.containerId || 'scan without a number'}, ${scan.surveyDate}`}
                className={primary && i === 0 ? btn.primary : btn.secondary}
              >
                {action}
              </button>
            </li>
          ))}
        </ul>
      )}
      {more && tasks.length > SHOWN && (
        <p className="border-t border-line px-4 py-2.5 text-sm text-ink-3">{tasks.length - SHOWN} more in {more.label}.</p>
      )}
    </Box>
  );
}

const CAMERA: Record<CameraInfo['state'], { label: string; tone: Tone }> = {
  live: { label: 'Live', tone: 'ok' },
  unstable: { label: 'Unstable', tone: 'warn' },
  down: { label: 'Down', tone: 'stop' },
  off: { label: 'Not installed', tone: 'idle' },
};

export function GateCameras() {
  const { cameras } = useScanner();
  return (
    <Box
      title="Gate cameras"
      action={cameras?.connected && <Chip tone={cameras.scanning ? 'ok' : 'warn'}>{cameras.scanning ? 'Automatic scanning on' : 'Automatic scanning off'}</Chip>}
    >
      {cameras && !cameras.connected && <p className="mb-3 text-sm text-stop">The CCTV server cannot be reached.</p>}
      <ul className="divide-y divide-line">
        {CAMERAS.map((c) => {
          const camera = cameras?.connected ? cameras.cameras.find((k) => k.id === c.id) : undefined;
          const state = camera ? CAMERA[camera.state] : { label: 'Unknown', tone: 'idle' as Tone };
          return (
            <li key={c.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              {c.label}
              <Chip tone={state.tone}>{state.label}</Chip>
            </li>
          );
        })}
      </ul>
      <Link href="/streams" className={`${btn.secondary} mt-3`}>Open CCTV</Link>
    </Box>
  );
}

/** Hanya dipanggil per scan, jadi jam tidak dibaca saat halaman dibuat di server. */
export const isToday = (time: string) => new Date(time).toDateString() === new Date().toDateString();
