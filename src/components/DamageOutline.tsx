import type { DefectItem } from '@/types/cdd';

/**
 * The real outline of a finding, drawn inside its box. Renders nothing unless a segmentation
 * model sent an outline: the box is then all we know, and it is never turned into a made-up shape.
 */
export function DamageOutline({ defect, color, dashed = false }: { defect: DefectItem; color: string; dashed?: boolean }) {
  if (!hasOutline(defect)) return null;
  const { x, y, w, h } = defect.bbox;
  return (
    <svg viewBox={`${x} ${y} ${w} ${h}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
      <polygon
        points={defect.polygon!.map((p) => `${p.x},${p.y}`).join(' ')}
        fill={color}
        fillOpacity={0.2}
        stroke={color}
        strokeWidth={2}
        strokeDasharray={dashed ? '6 4' : undefined}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/** With an outline the box itself is hidden, so the two are not drawn on top of each other. */
export const hasOutline = (defect: DefectItem) => (defect.polygon?.length ?? 0) >= 3;
