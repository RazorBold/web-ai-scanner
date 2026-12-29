'use client';

import React, { useRef, useState } from 'react';
import { type Corners as Area, type Point, validCorners as isValid } from '@/lib/surface';

const CORNER_NAME = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];
const ARROWS: Record<string, Point> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const LOUPE = 128;
const ZOOM = 5;

const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));
const points = (p: Point[]) => p.map(([x, y]) => `${x},${y}`).join(' ');
const rect = (x1: number, y1: number, x2: number, y2: number): Area => [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];

/** Dims the photo outside the area and outlines it. */
function Outline({ area }: { area: Area }) {
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none">
      <path fillRule="evenodd" fill="#0a1423" fillOpacity="0.55" d={`M0 0H100V100H0Z M${area.map((p) => p.join(' ')).join('L')}Z`} />
      <polygon points={points(area)} fill="none" stroke="#fff" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** The photo around one corner, enlarged, so the corner can be placed exactly. */
function Loupe({ area, corner, src, size }: { area: Area; corner: number; src: string; size: Point }) {
  const [w, h] = [size[0] * ZOOM, size[1] * ZOOM];
  const [x, y] = area[corner];
  const at = ([px, py]: Point): Point => [LOUPE / 2 + ((px - x) / 100) * w, LOUPE / 2 + ((py - y) / 100) * h];
  const [left, top] = at([0, 0]);
  return (
    <div
      aria-hidden
      className={`absolute top-1 z-30 rounded-md border-2 border-white shadow-lg overflow-hidden pointer-events-none bg-ink bg-no-repeat ${x > 50 ? 'left-1' : 'right-1'}`}
      style={{ width: LOUPE, height: LOUPE, boxSizing: 'content-box', backgroundImage: `url("${src}")`, backgroundSize: `${w}px ${h}px`, backgroundPosition: `${left}px ${top}px` }}
    >
      <svg width={LOUPE} height={LOUPE}>
        <polygon points={points(area.map(at))} fill="none" stroke="#fff" strokeWidth="1.5" />
        <circle cx={LOUPE / 2} cy={LOUPE / 2} r="5" fill="none" stroke="#f26a1b" strokeWidth="2" />
      </svg>
    </div>
  );
}

/**
 * Marks the container side on a photo inside an ImageFrame. Without an area, dragging draws a rectangle.
 * After that every corner moves on its own, so the shape fits a side photographed at an angle.
 * Arrow keys do the same (Shift for bigger steps). Without onChange it only shows the area.
 */
export function ContainerCorners({ area, src, onChange }: { area: Area | null; src?: string; onChange?: (a: Area) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number; area: Area } | null>(null);
  const [draft, setDraft] = useState<Area | null>(null);
  const [active, setActive] = useState<{ corner: number; size: Point } | null>(null);

  if (!onChange) return area && <Outline area={area} />;

  const at = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 };
  };
  const zoomOn = (corner: number) => {
    const r = ref.current!.getBoundingClientRect();
    setActive({ corner, size: [r.width, r.height] });
  };
  const grab = (e: React.PointerEvent, from: Area) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { ...at(e), area: from };
  };
  const drop = () => { start.current = null; };
  /** Runs act with the distance since the press and the area as it was then. */
  const drag = (e: React.PointerEvent, act: (from: Area, dx: number, dy: number) => void) => {
    if (!start.current) return;
    const p = at(e);
    act(start.current.area, p.x - start.current.x, p.y - start.current.y);
  };
  const moveAll = (a: Area, dx: number, dy: number) => {
    const [xs, ys] = [a.map((p) => p[0]), a.map((p) => p[1])];
    const mx = clamp(dx, -Math.min(...xs), 100 - Math.max(...xs));
    const my = clamp(dy, -Math.min(...ys), 100 - Math.max(...ys));
    onChange(a.map(([x, y]) => [clamp(x + mx), clamp(y + my)]));
  };
  const moveCorner = (a: Area, i: number, dx: number, dy: number) => {
    const next = a.map(([x, y], j): Point => (j === i ? [clamp(x + dx), clamp(y + dy)] : [x, y]));
    if (isValid(next)) onChange(next);
  };
  const onArrow = (e: React.KeyboardEvent, act: (dx: number, dy: number) => void) => {
    const step = ARROWS[e.key];
    if (!step) return;
    e.preventDefault();
    const size = e.shiftKey ? 1 : 0.1;
    act(step[0] * size, step[1] * size);
  };

  if (!area) {
    return (
      <div
        ref={ref}
        role="button"
        tabIndex={0}
        aria-label="Drag over the container to mark it, or press Enter for a shape you can adjust"
        className="absolute inset-0 z-20 cursor-crosshair touch-none"
        onPointerDown={(e) => grab(e, [])}
        onPointerMove={(e) => {
          if (!start.current) return;
          const [s, p] = [start.current, at(e)];
          const [x, y] = [clamp(p.x), clamp(p.y)];
          setDraft(rect(Math.min(s.x, x), Math.min(s.y, y), Math.max(s.x, x), Math.max(s.y, y)));
        }}
        onPointerUp={() => {
          drop();
          setDraft(null);
          if (draft && isValid(draft)) onChange(draft);
        }}
        onPointerCancel={() => { drop(); setDraft(null); }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          onChange(rect(10, 10, 90, 90));
        }}
      >
        {draft && <Outline area={draft} />}
      </div>
    );
  }

  return (
    <div ref={ref} className="absolute inset-0 z-20">
      <Outline area={area} />
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none">
        <polygon
          points={points(area)}
          role="button"
          tabIndex={0}
          aria-label="Container area, drag or use the arrow keys to move it"
          fill="transparent"
          className="pointer-events-auto cursor-move touch-none"
          onPointerDown={(e) => grab(e, area)}
          onPointerMove={(e) => drag(e, moveAll)}
          onPointerUp={drop}
          onPointerCancel={drop}
          onKeyDown={(e) => onArrow(e, (dx, dy) => moveAll(area, dx, dy))}
        />
      </svg>
      {area.map(([x, y], i) => (
        <button
          key={CORNER_NAME[i]}
          type="button"
          aria-label={`${CORNER_NAME[i]} corner of the container`}
          style={{ left: `${x}%`, top: `${y}%` }}
          className="absolute w-7 h-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white bg-harbor/30 ring-1 ring-harbor cursor-move touch-none"
          onFocus={() => zoomOn(i)}
          onBlur={() => setActive(null)}
          onPointerDown={(e) => { grab(e, area); zoomOn(i); }}
          onPointerMove={(e) => drag(e, (from, dx, dy) => moveCorner(from, i, dx, dy))}
          onPointerUp={() => { drop(); setActive(null); }}
          onPointerCancel={() => { drop(); setActive(null); }}
          onKeyDown={(e) => { if (ARROWS[e.key]) zoomOn(i); onArrow(e, (dx, dy) => moveCorner(area, i, dx, dy)); }}
        />
      ))}
      {active && src && <Loupe area={area} corner={active.corner} src={src} size={active.size} />}
    </div>
  );
}
