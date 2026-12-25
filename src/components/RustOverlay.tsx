'use client';

import React from 'react';
import Link from 'next/link';
import type { ContainerSide, RustScan } from '@/types/cdd';
import { PANEL_NAME, panelCode, panelQuad, rustSpots } from '@/lib/rust';

type Point = [number, number];
const points = (p: Point[]) => p.map(([x, y]) => `${x},${y}`).join(' ');

/** Rust masks and the 2 x 2 billing panels, drawn over a photo inside an ImageFrame. */
export function RustOverlay({ scan, side }: { scan: RustScan; side: ContainerSide }) {
  const quads = scan.panels.map((p) => ({ ...p, quad: panelQuad(scan.corners, p.box) }));
  return (
    <div className="absolute inset-0 pointer-events-none z-10">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
        {rustSpots(scan).map((s, i) => (
          <polygon key={i} points={points(s)} fill="#14b8d4" fillOpacity="0.5" stroke="#14b8d4" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
        {quads.map((q) => (
          <polygon key={q.index} points={points(q.quad)} fill="none" stroke={q.over ? '#e0301e' : '#ffffff'} strokeOpacity={q.over ? 1 : 0.7} strokeWidth={q.over ? 3 : 1.5} vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      {quads.map((q) => (
        <span
          key={q.index}
          style={{ left: `${(q.quad[2][0] + q.quad[3][0]) / 2}%`, top: `${Math.min(q.quad[2][1], q.quad[3][1])}%` }}
          className={`absolute -translate-x-1/2 -translate-y-[130%] px-1.5 py-0.5 rounded text-xs font-semibold whitespace-nowrap ${q.over ? 'bg-brand text-white' : 'bg-stage/80 text-white'}`}
        >
          {panelCode(side, q.index)} {q.pct.toFixed(1)}%
        </span>
      ))}
    </div>
  );
}

/** Rust % per panel in words, with the limit each panel is judged by. */
export function RustPanels({ scan, side }: { scan: RustScan; side: ContainerSide }) {
  return (
    <div className="text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-semibold text-ink">Rust per panel</span>
        <span className="text-ink-3">
          Billed as a whole panel above {scan.thresholdPct}%.{' '}
          <Link href="/sync#rust-limit" className="text-harbor underline">Change limit</Link>
        </span>
      </div>
      <ol className="mt-2 grid grid-cols-2 gap-2">
        {scan.panels.map((p) => (
          <li key={p.index} className={`rounded-md border px-2 py-1.5 ${p.over ? 'border-stop bg-stop-50 text-stop' : 'border-line text-ink'}`}>
            <span className="block text-xs opacity-80">{panelCode(side, p.index)}, {PANEL_NAME[p.index]}</span>
            <span className="font-semibold tabular-nums">{p.pct.toFixed(1)}%</span>
          </li>
        ))}
      </ol>
      {scan.wholePhoto && (
        <p className="mt-2 text-signal-700">
          No container area was marked, so the whole photo was measured. Any background makes the rust % too low.
        </p>
      )}
    </div>
  );
}
