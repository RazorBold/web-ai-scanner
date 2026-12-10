'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { useScanner } from '@/context/ScannerContext';
import { CameraStream } from '@/types/cdd';
import { PageHeader, btn, panel } from '@/components/ui';

const ENV_FILTERS: { id: CameraStream['envFilter']; label: string }[] = [
  { id: 'Standard', label: 'Daylight' },
  { id: 'Anti-Glare', label: 'Glare' },
  { id: 'Rain Filter', label: 'Rain' },
  { id: 'Low-Light IR', label: 'Night IR' },
];

const ANGLE_LABEL: Record<CameraStream['angle'], string> = { LEFT: 'Left', RIGHT: 'Right', TOP: 'Roof', REAR: 'Rear end' };

function getFilterCss(filter: CameraStream['envFilter']) {
  switch (filter) {
    case 'Low-Light IR':
      return 'brightness-125 contrast-125 saturate-50 hue-rotate-15';
    case 'Rain Filter':
      return 'contrast-125 brightness-105 saturate-110';
    case 'Anti-Glare':
      return 'contrast-110 brightness-95 saturate-90';
    default:
      return '';
  }
}

const STATUS: Record<CameraStream['status'], { dot: string; label: string }> = {
  ONLINE: { dot: 'bg-ok', label: 'Live' },
  DEGRADED: { dot: 'bg-signal', label: 'Unstable' },
  OFFLINE: { dot: 'bg-stop', label: 'Offline' },
};

export default function CamerasPage() {
  const router = useRouter();
  const { streams, updateStreamFilter, toggleStreamCalibration, setActiveSide } = useScanner();
  const online = streams.filter((s) => s.status === 'ONLINE').length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Cameras"
        description="Check each portal camera is live and calibrated, and match image processing to the weather at the gate."
      >
        <span className="text-[15px] text-ink-2">
          <strong className="text-ink">{online}</strong> of {streams.length} live
        </span>
      </PageHeader>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {streams.map((stream) => {
          const st = STATUS[stream.status];
          return (
            <article key={stream.id} className={`${panel} overflow-hidden flex flex-col`}>
              <div className="relative aspect-video bg-ink overflow-hidden">
                <img src={stream.previewImage} alt={`${stream.name} preview`} className={`absolute inset-0 w-full h-full object-cover transition-[filter] ${getFilterCss(stream.envFilter)}`} />
                <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-paper text-xs font-semibold text-ink">
                  <span className={`w-2 h-2 rounded-full ${st.dot}`} />
                  {st.label}
                </span>
                <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded bg-ink/80 text-xs text-white">
                  {stream.resolution}, {stream.fps} fps
                </span>
              </div>

              <div className="p-4 flex-1 flex flex-col gap-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold text-ink">{stream.name}</h2>
                    <div className="text-sm text-ink-3">{stream.gate}, {ANGLE_LABEL[stream.angle].toLowerCase()} angle</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleStreamCalibration(stream.id)}
                    className={`shrink-0 px-2 py-1 rounded text-xs font-semibold transition-colors ${
                      stream.calibrated ? 'bg-ok-50 text-ok hover:bg-ok/15' : 'bg-signal-50 text-signal-700 hover:bg-signal-100'
                    }`}
                    title="Perspective calibration is needed to measure damage in cm²"
                  >
                    {stream.calibrated ? 'Calibrated' : 'Needs calibration'}
                  </button>
                </div>

                <code className="block px-2.5 py-1.5 rounded bg-yard text-xs text-ink-2 truncate font-mono">{stream.rtspUrl}</code>

                <fieldset>
                  <legend className="text-sm text-ink-2 mb-1.5">Conditions</legend>
                  <div className="grid grid-cols-4 rounded-md border border-line p-0.5">
                    {ENV_FILTERS.map((flt) => {
                      const active = stream.envFilter === flt.id;
                      return (
                        <button
                          key={flt.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => updateStreamFilter(stream.id, flt.id)}
                          className={`h-8 rounded text-sm transition-colors ${active ? 'bg-harbor text-white font-semibold' : 'text-ink-2 hover:text-ink'}`}
                        >
                          {flt.label}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                <button
                  type="button"
                  onClick={() => { setActiveSide(stream.angle); router.push('/'); }}
                  className={`${btn.secondary} mt-auto w-full`}
                >
                  View this angle in the inspection
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
