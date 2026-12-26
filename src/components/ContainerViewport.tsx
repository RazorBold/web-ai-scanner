'use client';

import React, { useMemo, useRef, useState } from 'react';
import { CameraCapture, DefectItem, RateCard, ViewMode } from '@/types/cdd';
import { calculateDefectCost, formatCurrency, getDefectColor } from '@/lib/iso6346';
import { MARKABLE_TYPES, defectLabel, typeWord } from '@/lib/damage-review';
import { DamageOutline, hasOutline } from '@/components/DamageOutline';
import { Trash2 } from 'lucide-react';
import { ImageFrame } from '@/components/ImageFrame';

interface ContainerViewportProps {
  capture: CameraCapture;
  containerId: string;
  isoCode: string;
  trailerPlate: string;
  viewMode: ViewMode;
  rateCard: RateCard;
  editable?: boolean;
  onDeleteDefect?: (defectId: string) => void;
  onUpdateDefect?: (defectId: string, patch: Partial<DefectItem>) => void;
  /** The card is full screen: photos grow to fill it and findings get their names. */
  expanded?: boolean;
  /** Drag on the photo to draw a box; it is handed to onDrawn. */
  drawing?: boolean;
  onDrawn?: (box: Box) => void;
  /** A drawn box waiting for its details, shown until saved or cancelled. */
  draft?: Box | null;
}

type Box = { x: number; y: number; w: number; h: number };

const SIDE_NAME: Record<CameraCapture['side'], string> = {
  LEFT: 'left side',
  RIGHT: 'right side',
  TOP: 'roof',
  REAR: 'rear end',
};

export function ContainerViewport({
  capture,
  containerId,
  isoCode,
  trailerPlate,
  viewMode,
  rateCard,
  editable = false,
  onDeleteDefect,
  onUpdateDefect,
  expanded = false,
  drawing = false,
  onDrawn,
  draft = null,
}: ContainerViewportProps) {
  const fit = expanded;
  const [hoveredDefectId, setHoveredDefectId] = useState<string | null>(null);
  const costSummary = useMemo(() => {
    let totalArea = 0;
    let totalCost = 0;
    const byCategory = new Map<string, { label: string; area: number; cost: number; color: string }>();

    for (const d of capture.defects) {
      const c = calculateDefectCost(d, rateCard);
      totalArea += d.areaCm2;
      totalCost += c;
      const key = `${d.type}-${d.severity}`;
      const existing = byCategory.get(key);
      if (existing) {
        existing.area += d.areaCm2;
        existing.cost += c;
      } else {
        byCategory.set(key, {
          label: `${titleCase(d.type)}, ${d.severity.toLowerCase()}`,
          area: d.areaCm2,
          cost: c,
          color: getDefectColor(d.type, d.severity).stroke,
        });
      }
    }
    return { totalArea, totalCost, categories: Array.from(byCategory.values()) };
  }, [capture.defects, rateCard]);

  if (viewMode === 'quad') {
    // Foto samping kontainer sangat lebar, jadi ditumpuk supaya tetap besar. Di layar penuh cukup dua kolom.
    const wide = Boolean(capture.width && capture.height && capture.width / capture.height > 2.5);
    return (
      <div className={`grid grid-cols-1 gap-3 ${wide && !expanded ? '' : 'md:grid-cols-2'}`}>
        {QUAD.map((q) => (
          <SinglePanel
            key={q.mode}
            title={q.mode === 'ocr' ? `Read: ${containerId}, ${isoCode}` : q.label}
            capture={capture}
            containerId={containerId}
            isoCode={isoCode}
            trailerPlate={trailerPlate}
            mode={q.mode}
            hoveredDefectId={hoveredDefectId}
            onHoverDefect={setHoveredDefectId}
            showLabels={expanded}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <SinglePanel
        capture={capture}
        containerId={containerId}
        isoCode={isoCode}
        trailerPlate={trailerPlate}
        mode={viewMode}
        hoveredDefectId={hoveredDefectId}
        onHoverDefect={setHoveredDefectId}
        maxRatio={2.4}
        fit={fit}
        drawing={drawing}
        onDrawn={onDrawn}
        draft={draft}
      />

      {viewMode === 'markers' && (
        <div className={`border-t border-line ${expanded ? 'pt-2' : 'pt-4'}`}>
          <div className={`flex items-center justify-between gap-3 ${expanded ? 'mb-1' : 'mb-3'}`}>
            <h3 className={`${expanded ? 'text-sm' : 'text-[15px]'} font-semibold text-ink`}>
              {capture.defects.length} {capture.defects.length === 1 ? 'finding' : 'findings'} on the {SIDE_NAME[capture.side]}
            </h3>
            {editable && (
              <span className="text-sm text-ink-3">Remove a marker if the model got it wrong.</span>
            )}
          </div>
          {capture.defects.length === 0 ? (
            <p className="text-sm text-ok">No damage found on this side.</p>
          ) : (
            <ul className={`grid gap-x-6 ${expanded ? 'grid-cols-2 md:grid-cols-3 xl:grid-cols-4 text-xs' : 'grid-cols-1 sm:grid-cols-2 text-sm'}`}>
              {capture.defects.map((defect) => {
                const colors = getDefectColor(defect.type, defect.severity);
                const active = hoveredDefectId === defect.id;
                return (
                  <li
                    key={defect.id}
                    onMouseEnter={() => setHoveredDefectId(defect.id)}
                    onMouseLeave={() => setHoveredDefectId(null)}
                    className={`flex items-center ${expanded ? 'gap-2 py-1' : 'gap-3 py-2'} border-b border-line transition-colors ${active ? 'bg-harbor-50 -mx-2 px-2 rounded' : ''}`}
                  >
                    <span
                      className={`${expanded ? 'w-5 h-5 text-[10px]' : 'w-6 h-6 text-xs'} rounded font-bold flex items-center justify-center shrink-0 text-black`}
                      style={{ backgroundColor: colors.stroke }}
                    >
                      {defect.markerNumber}
                    </span>
                    <span className="flex-1 min-w-0 truncate text-ink">{defect.label}</span>
                    {defect.isNewDamage && (
                      <span className="px-1.5 py-0.5 rounded bg-harbor-50 text-harbor text-xs font-semibold shrink-0">
                        New
                      </span>
                    )}
                    <span className={`shrink-0 tabular-nums ${defect.manual ? 'text-ink-3' : 'text-ai'}`} title={defect.manual ? 'Marked by a person' : 'Model confidence'}>
                      {defect.manual ? 'Manual' : `${Math.round(defect.confidence * 100)}%`}
                    </span>
                    {editable && onUpdateDefect && (
                      <select
                        value={defect.type}
                        onChange={(e) => {
                          const type = e.target.value as DefectItem['type'];
                          onUpdateDefect(defect.id, { type, label: defectLabel(type, defect.severity) });
                        }}
                        className="w-24 rounded border border-line bg-paper px-1 py-0.5 text-xs text-ink"
                        aria-label={`Edit marker ${defect.markerNumber} type`}
                      >
                        {(MARKABLE_TYPES.includes(defect.type) ? MARKABLE_TYPES : [defect.type, ...MARKABLE_TYPES]).map((t) => (
                          <option key={t} value={t}>{typeWord(t)}</option>
                        ))}
                      </select>
                    )}
                    {editable && onDeleteDefect && (
                      <button
                        type="button"
                        onClick={() => onDeleteDefect(defect.id)}
                        className="p-1 -mr-1 rounded text-ink-3 hover:text-stop hover:bg-stop-50 transition-colors"
                        aria-label={`Remove marker ${defect.markerNumber}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {viewMode === 'cost' && (
        <div className="border-t border-line pt-4">
          <div className="flex flex-wrap items-end justify-between gap-4 pb-3 border-b border-line">
            <div>
              <div className="text-sm text-ink-3">Damaged area, {SIDE_NAME[capture.side]}</div>
              <div className="font-display text-3xl font-semibold text-ink">
                {costSummary.totalArea.toLocaleString('en-US', { maximumFractionDigits: 1 })}
                <span className="ml-1 text-lg text-ink-2">cm²</span>
              </div>
            </div>
            <div className="text-right">
              <div className="text-sm text-ink-3">Repair estimate</div>
              <div className="font-display text-3xl font-semibold text-harbor">
                {formatCurrency(costSummary.totalCost, rateCard.currency)}
              </div>
            </div>
          </div>

          {costSummary.categories.length === 0 ? (
            <p className="pt-3 text-sm text-ok">Nothing to repair on this side.</p>
          ) : (
            <table className="w-full mt-1 text-sm">
              <tbody>
                {costSummary.categories.map((cat) => (
                  <tr key={cat.label} className="border-b border-line last:border-0">
                    <td className="py-2">
                      <span className="inline-flex items-center gap-2">
                        <span className="w-3 h-3 rounded-sm" style={{ backgroundColor: cat.color }} />
                        {cat.label}
                      </span>
                    </td>
                    <td className="py-2 text-right text-ink-2">
                      {Math.round(cat.area).toLocaleString('en-US')} cm²
                    </td>
                    <td className="py-2 pl-6 text-right font-semibold text-ink">
                      {formatCurrency(cat.cost, rateCard.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

type PanelMode = 'raw' | 'markers' | 'heatmap' | 'cost' | 'ocr';

const QUAD: { mode: PanelMode; label: string }[] = [
  { mode: 'raw', label: 'Photo' },
  { mode: 'heatmap', label: 'Heat map' },
  { mode: 'ocr', label: 'Number read' },
  { mode: 'markers', label: 'Damage' },
];

function titleCase(s: string) {
  const t = s.replace('_', ' ').toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function SinglePanel({
  title,
  capture,
  containerId,
  isoCode,
  trailerPlate,
  mode,
  hoveredDefectId,
  onHoverDefect,
  maxRatio,
  minRatio,
  showLabels = false,
  fit,
  drawing = false,
  onDrawn,
  draft = null,
}: {
  title?: string;
  capture: CameraCapture;
  containerId: string;
  isoCode?: string;
  trailerPlate?: string;
  mode: PanelMode;
  hoveredDefectId: string | null;
  onHoverDefect: (id: string | null) => void;
  maxRatio?: number;
  minRatio?: number;
  /** Show wide scans whole instead of side-scrolling. */
  fit?: boolean;
  /** Print each finding's name beside its number (room for it when enlarged). */
  showLabels?: boolean;
  drawing?: boolean;
  onDrawn?: (box: Box) => void;
  draft?: Box | null;
}) {
  return (
		<ImageFrame
			src={capture.imageUrl}
			alt={`${capture.side} camera view of ${containerId}`}
			width={capture.width}
			height={capture.height}
			maxRatio={fit ? Infinity : maxRatio}
			minRatio={minRatio}
			hud={
				<>
					{/* Camera stamp — kept dark: it sits on the photo, not on the page */}
					<div className='pointer-events-none absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-stage/80 text-xs text-white z-20'>
						{[capture.cameraId, capture.timestamp].filter(Boolean).join(", ")}
					</div>
					{title && (
						<div className='pointer-events-none absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded bg-paper text-sm font-semibold text-ink z-20'>
							{title}
						</div>
					)}
				</>
			}>
			{!capture.imageUrl && (
				<div className='flex flex-col items-center justify-center min-h-64 bg-yard text-ink-3 rounded-lg'>
					<span>No photo uploaded</span>
					<span className='text-xs mt-1'>
						Upload a {capture.side.toLowerCase()} photo to inspect this side.
					</span>
				</div>
			)}

			{mode === "heatmap" && (
				<svg
					viewBox='0 0 100 100'
					preserveAspectRatio='none'
					className='absolute inset-0 w-full h-full pointer-events-none z-10 fade-in'>
					<defs>
						{capture.defects.map((d) => (
							<radialGradient
								key={`grad-${d.id}`}
								id={`heat-${d.id}`}
								cx='50%'
								cy='50%'
								r='50%'>
								<stop
									offset='0%'
									stopColor='#e0301e'
									stopOpacity={0.9 * d.hotspot.intensity}
								/>
								<stop
									offset='35%'
									stopColor='#f26a1b'
									stopOpacity={0.75 * d.hotspot.intensity}
								/>
								<stop
									offset='62%'
									stopColor='#facc15'
									stopOpacity={0.55 * d.hotspot.intensity}
								/>
								<stop
									offset='82%'
									stopColor='#14b8d4'
									stopOpacity={0.35 * d.hotspot.intensity}
								/>
								<stop offset='100%' stopColor='#1e5aa8' stopOpacity='0' />
							</radialGradient>
						))}
					</defs>
					<rect width='100' height='100' fill='#0e2240' fillOpacity='0.3' />
					{capture.defects.map((d) => (
						<circle
							key={`spot-${d.id}`}
							cx={d.hotspot.cx}
							cy={d.hotspot.cy}
							r={d.hotspot.r * 1.45}
							fill={`url(#heat-${d.id})`}
						/>
					))}
				</svg>
			)}

			{mode === "cost" && (
				<svg
					viewBox='0 0 100 100'
					preserveAspectRatio='none'
					className='absolute inset-0 w-full h-full pointer-events-none z-10 fade-in'>
					{capture.defects.map((d) => {
						const colors = getDefectColor(d.type, d.severity);
						return (
							<rect
								key={`mask-${d.id}`}
								x={d.bbox.x}
								y={d.bbox.y}
								width={d.bbox.w}
								height={d.bbox.h}
								rx='0.6'
								fill={colors.stroke}
								fillOpacity='0.45'
								stroke={colors.stroke}
								strokeWidth='0.35'
							/>
						);
					})}
				</svg>
			)}

			{mode === "markers" && (
				<div key={capture.imageUrl} className='absolute inset-0 z-10 overflow-hidden'>
					<div className='scan-beam no-print' />
					{capture.defects.map((d: DefectItem) => {
						const colors = getDefectColor(d.type, d.severity);
						const isHovered = hoveredDefectId === d.id;
						return (
							<div
								key={d.id}
								onMouseEnter={() => onHoverDefect(d.id)}
								onMouseLeave={() => onHoverDefect(null)}
								style={{
									left: `${d.bbox.x}%`,
									top: `${d.bbox.y}%`,
									width: `${d.bbox.w}%`,
									height: `${d.bbox.h}%`,
									borderColor: hasOutline(d) ? "transparent" : colors.stroke,
									backgroundColor: isHovered ? colors.bg : "transparent",
									animationDelay: `${Math.round(d.bbox.x * 9)}ms`,
								}}
								className={`absolute mark-in border-2 rounded-[2px] transition-colors ${isHovered ? "z-20 outline-2 outline-white" : ""}`}>
								<DamageOutline defect={d} color={colors.stroke} />
								<span
									style={{ backgroundColor: colors.stroke }}
									className='absolute -top-[22px] -left-[2px] min-w-[22px] h-5 px-1 rounded-t-[3px] text-xs font-bold text-black flex items-center justify-center whitespace-nowrap'>
									{d.markerNumber}
									{(isHovered || showLabels) && (
										<span className='ml-1 font-semibold'>{d.label}</span>
									)}
								</span>
							</div>
						);
					})}
				</div>
			)}

			{mode === "markers" && draft && (
				<div
					style={{
						left: `${draft.x}%`,
						top: `${draft.y}%`,
						width: `${draft.w}%`,
						height: `${draft.h}%`,
					}}
					className='absolute z-20 border-[3px] border-harbor bg-harbor/25 rounded-[2px] pointer-events-none'>
					<span className='absolute -top-[22px] -left-[3px] h-5 px-1.5 rounded-t-[3px] bg-brand text-white text-xs font-bold flex items-center whitespace-nowrap'>
						New marker
					</span>
				</div>
			)}

			{mode === "markers" && drawing && onDrawn && (
				<DrawLayer onDrawn={onDrawn} />
			)}

			{(mode === "ocr" || mode === "raw") && (
				<div className='absolute inset-0 pointer-events-none z-10 fade-in'>
					{capture.ocrBbox && (
						<OcrBox box={capture.ocrBbox} color='#1e5aa8' label={containerId} />
					)}
					{capture.isoBbox && isoCode && (
						<OcrBox
							box={capture.isoBbox}
							color='#1e5aa8'
							label={isoCode}
							below
						/>
					)}
					{capture.plateBbox && trailerPlate && (
						<OcrBox
							box={capture.plateBbox}
							color='#f26a1b'
							label={trailerPlate}
						/>
					)}
				</div>
			)}
		</ImageFrame>
	);
}

/** Captures a drag on the photo and reports the box in % of the photo. */
function DrawLayer({ onDrawn }: { onDrawn: (box: Box) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [start, setStart] = useState<{ x: number; y: number } | null>(null);
  const [end, setEnd] = useState<{ x: number; y: number } | null>(null);

  const point = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const clamp = (v: number) => Math.min(100, Math.max(0, v));
    return { x: clamp(((e.clientX - r.left) / r.width) * 100), y: clamp(((e.clientY - r.top) / r.height) * 100) };
  };
  const box = start && end
    ? { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), w: Math.abs(end.x - start.x), h: Math.abs(end.y - start.y) }
    : null;

  return (
    <div
      ref={ref}
      className="absolute inset-0 z-30 cursor-crosshair touch-none"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const p = point(e);
        setStart(p);
        setEnd(p);
      }}
      onPointerMove={(e) => start && setEnd(point(e))}
      onPointerUp={() => {
        // Ignore clicks and slips; a real mark is at least a few pixels across.
        if (box && box.w > 0.3 && box.h > 0.3) onDrawn(box);
        setStart(null);
        setEnd(null);
      }}
    >
      <div className="absolute inset-0 bg-black/25 pointer-events-none" />
      {box && (
        <div
          style={{ left: `${box.x}%`, top: `${box.y}%`, width: `${box.w}%`, height: `${box.h}%` }}
          className="absolute border-2 border-dashed border-white bg-white/15 rounded-[2px] pointer-events-none"
        />
      )}
    </div>
  );
}

function OcrBox({
  box,
  color,
  label,
  below = false,
}: {
  box: { x: number; y: number; w: number; h: number };
  color: string;
  label: string;
  below?: boolean;
}) {
  return (
    <div
      style={{ left: `${box.x}%`, top: `${box.y}%`, width: `${box.w}%`, height: `${box.h}%`, borderColor: color }}
      className="absolute border-2 rounded-[2px]"
    >
      <span
        style={{ backgroundColor: color }}
        className={`absolute ${below ? '-bottom-[22px]' : '-top-[22px]'} -left-[2px] h-5 px-1.5 rounded-[3px] text-xs font-semibold text-white whitespace-nowrap flex items-center`}
      >
        {label}
      </span>
    </div>
  );
}
