'use client';

import React, { useRef, useState } from 'react';
import type { CameraCapture, DefectItem } from '@/types/cdd';
import { ImageFrame } from '@/components/ImageFrame';
import { getDefectColor } from '@/lib/iso6346';
import { classOf } from '@/lib/damage-class';
import { spotAt } from '@/lib/final-check';
import { panelCode, panelQuad, rustSpots } from '@/lib/rust';

type Point = [number, number];
type Rect = DefectItem['bbox'];
const points = (p: Point[]) => p.map((q) => q.join(',')).join(' ');
const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));

/** Reads a pointer position as % of the photo. */
function usePhotoPoint() {
  const ref = useRef<HTMLDivElement>(null);
  const at = (e: React.PointerEvent): Point => {
    const r = ref.current!.getBoundingClientRect();
    return [clamp(((e.clientX - r.left) / r.width) * 100), clamp(((e.clientY - r.top) / r.height) * 100)];
  };
  return { ref, at };
}

/** The line a scratch's length was measured along. */
function ScratchLine({ line }: { line: Point[] }) {
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none z-10" aria-hidden>
      <polyline points={points(line)} fill="none" stroke="#fff" strokeWidth="2" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Enlarged cut-out around a finding, so a small dent can be judged, and its box fitted, without zooming by hand. */
export function CloseUp({ capture, box, line, color, onResize }: { capture: CameraCapture; box: Rect; line?: Point[]; color: string; onResize?: (box: Rect) => void }) {
  const [W, H] = [capture.width || 16, capture.height || 9];
  // The cut-out is 2:1, wide enough to see what surrounds the damage.
  const w = Math.min(100, Math.max(box.w * 2, ((box.h * H) / W) * 4, 9));
  const h = Math.min(100, ((w / 2) * W) / H);
  const x = clamp(box.x + box.w / 2 - w / 2, 0, 100 - w);
  const y = clamp(box.y + box.h / 2 - h / 2, 0, 100 - h);
  return (
    <div className="relative w-full overflow-hidden rounded-md bg-stage" style={{ aspectRatio: `${w * W} / ${h * H}` }}>
      {/* The whole photo, enlarged and shifted; positions inside it are still % of the photo. */}
      <div className="absolute" style={{ width: `${10000 / w}%`, height: `${10000 / h}%`, left: `${(-x / w) * 100}%`, top: `${(-y / h) * 100}%` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={capture.imageUrl} alt="Close-up of this finding" draggable={false} className="absolute inset-0 w-full h-full max-w-none" />
        {line && <ScratchLine line={line} />}
        {onResize
          ? <BoxHandles box={box} color={color} onChange={onResize} />
          : <div className="absolute border-2 rounded-[2px]" style={{ borderColor: color, left: `${box.x}%`, top: `${box.y}%`, width: `${box.w}%`, height: `${box.h}%` }} />}
      </div>
    </div>
  );
}

/** Drag to draw. A box for a dent, scratch or hole; a free outline for rust. A click goes to onTap. */
function DrawLayer({ free, onDrawn, onTap }: { free: boolean; onDrawn: (shape: Point[]) => void; onTap?: (p: Point) => void }) {
  const { ref, at } = usePhotoPoint();
  const [path, setPath] = useState<Point[]>([]);
  const [a, b] = [path[0], path[path.length - 1]];
  const shape: Point[] = !a ? [] : free ? path : [a, [b[0], a[1]], b, [a[0], b[1]]];
  const xs = shape.map((p) => p[0]);
  const ys = shape.map((p) => p[1]);
  const big = shape.length > 2 && Math.max(...xs) - Math.min(...xs) > 0.3 && Math.max(...ys) - Math.min(...ys) > 0.3;
  return (
    <div
      ref={ref}
      className="absolute inset-0 z-30 cursor-crosshair touch-none"
      onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); setPath([at(e)]); }}
      onPointerMove={(e) => {
        if (!a) return;
        const p = at(e);
        if (!free) setPath([a, p]);
        else if (Math.hypot(p[0] - b[0], p[1] - b[1]) > 0.3) setPath([...path, p]);
      }}
      onPointerUp={() => {
        setPath([]);
        if (big) onDrawn(shape);
        else if (a) onTap?.(a);
      }}
      onPointerCancel={() => setPath([])}
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none">
        {big && <polygon points={points(shape)} fill="#fff" fillOpacity="0.25" stroke="#fff" strokeWidth="2" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />}
      </svg>
    </div>
  );
}

/** Four handles to fit a box to the damage; the new box is handed over when the pointer is released. */
function BoxHandles({ box, color, onChange }: { box: Rect; color: string; onChange: (b: Rect) => void }) {
  const { ref, at } = usePhotoPoint();
  const [draft, setDraft] = useState<Rect | null>(null);
  const b = draft ?? box;
  const resize = (from: Rect, i: number, [px, py]: Point): Rect => {
    let [x1, y1, x2, y2] = [from.x, from.y, from.x + from.w, from.y + from.h];
    if (i % 2 === 0) x1 = Math.min(px, x2 - 0.4); else x2 = Math.max(px, x1 + 0.4);
    if (i < 2) y1 = Math.min(py, y2 - 0.4); else y2 = Math.max(py, y1 + 0.4);
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  };
  return (
    <div ref={ref} className="absolute inset-0 z-30 pointer-events-none">
      <div className="absolute border-2 border-dashed" style={{ borderColor: color, left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%` }} />
      {['Top left', 'Top right', 'Bottom left', 'Bottom right'].map((name, i) => {
        const p: Point = [i % 2 ? b.x + b.w : b.x, i < 2 ? b.y : b.y + b.h];
        return (
          <button
            key={name}
            type="button"
            aria-label={`${name} corner of the damage box`}
            style={{ left: `${p[0]}%`, top: `${p[1]}%` }}
            className="pointer-events-auto absolute w-4 h-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-brand touch-none cursor-move after:absolute after:-inset-2.5 after:content-['']"
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDraft(box); }}
            onPointerMove={(e) => { if (draft) setDraft(resize(draft, i, at(e))); }}
            onPointerUp={() => { if (draft) onChange(draft); setDraft(null); }}
            onPointerCancel={() => setDraft(null)}
            onKeyDown={(e) => {
              const step = { ArrowLeft: [-0.2, 0], ArrowRight: [0.2, 0], ArrowUp: [0, -0.2], ArrowDown: [0, 0.2] }[e.key];
              if (!step) return;
              e.preventDefault();
              e.stopPropagation();
              onChange(resize(box, i, [clamp(p[0] + step[0]), clamp(p[1] + step[1])]));
            }}
          />
        );
      })}
    </div>
  );
}

/** The photo of one side. Only the finding being judged stands out; checked ones fade. */
export function ReviewPhoto({
  capture,
  checked,
  selected,
  onSelect,
  drawing,
  onDrawn,
  rustMode,
  onSpot,
}: {
  capture: CameraCapture;
  checked: string[];
  selected?: DefectItem;
  onSelect: (id: string) => void;
  drawing: boolean;
  onDrawn: (shape: Point[]) => void;
  rustMode: boolean;
  /** A rust spot was clicked while correcting rust. */
  onSpot: (p: Point) => void;
}) {
  const scan = capture.rustScan;
  const spots = scan ? rustSpots(scan) : [];
  const boxes = capture.defects.filter((d) => !d.rustPanel);
  const panel = selected?.rustPanel ? selected.panelSection : null;
  const showRust = rustMode || panel !== null || selected?.type !== 'RUST';
  return (
    <ImageFrame src={capture.imageUrl} alt={`${capture.side.toLowerCase()} side of the container`} width={capture.width} height={capture.height} maxRatio={Infinity}>
      {scan && showRust && (
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none z-10">
          {spots.map((s, i) => (
            <polygon key={i} points={points(s)} fill="#14b8d4" fillOpacity={rustMode || panel !== null ? 0.5 : 0.18} stroke="#14b8d4" strokeOpacity={rustMode || panel !== null ? 1 : 0.5} vectorEffect="non-scaling-stroke" />
          ))}
          {scan.panels.map((p) => (
            <polygon key={p.index} points={points(panelQuad(scan.corners, p.box))} fill="none" stroke={p.index === panel ? '#f26a1b' : '#fff'} strokeOpacity={p.index === panel ? 1 : 0.45} strokeWidth={p.index === panel ? 4 : 1} vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
      )}
      {scan && rustMode && scan.panels.map((p) => {
        const q = panelQuad(scan.corners, p.box);
        return (
          <span key={p.index} className={`pointer-events-none absolute z-20 m-1 px-1.5 py-0.5 rounded text-xs font-semibold text-white ${p.pct > scan.thresholdPct ? 'bg-brand' : 'bg-stage/80'}`} style={{ left: `${q[0][0]}%`, top: `${q[0][1]}%` }}>
            {panelCode(capture.side, p.index)} {p.pct.toFixed(1)}%
          </span>
        );
      })}

      {!rustMode && !drawing && selected?.type === 'SCRATCH' && selected.line && <ScratchLine line={selected.line} />}
      {!rustMode && !drawing && boxes.map((d) => {
        const on = d.id === selected?.id;
        const done = checked.includes(d.id);
        const color = getDefectColor(d.type).stroke;
        return (
          <button
            key={d.id}
            type="button"
            tabIndex={-1}
            onClick={() => onSelect(d.id)}
            aria-label={`${classOf(d.type).label} ${d.markerNumber}${done ? ', checked' : ''}`}
            title={`${classOf(d.type).label} ${d.markerNumber}`}
            className={`absolute rounded-[2px] ${on ? 'z-20 border-[3px] outline-2 outline-white' : `z-10 border-2 hover:opacity-100 ${done ? 'opacity-50' : 'opacity-80'}`}`}
            style={{ left: `${d.bbox.x}%`, top: `${d.bbox.y}%`, width: `${d.bbox.w}%`, height: `${d.bbox.h}%`, borderColor: color }}
          >
            {on && (
              <span className="absolute -top-6 -left-1 h-5 px-1.5 rounded text-xs font-bold text-black whitespace-nowrap" style={{ backgroundColor: color }}>
                {classOf(d.type).label} {d.markerNumber}
              </span>
            )}
          </button>
        );
      })}

      {(drawing || rustMode) && (
        <DrawLayer free={rustMode} onDrawn={onDrawn} onTap={rustMode ? (p) => spotAt(spots, p) >= 0 && onSpot(p) : undefined} />
      )}
    </ImageFrame>
  );
}
