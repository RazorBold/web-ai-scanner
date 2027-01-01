'use client';

import React from 'react';
import type { CameraCapture, DefectItem } from '@/types/cdd';
import { DAMAGE_CLASSES, type DamageClass, OTHER_CLASS, classColor, classOf } from '@/lib/damage-class';

/** Damage classes shown on the photo. Empty means all of them. */
export type ShownDamage = DamageClass['id'][];

export const isShown = (shown: ShownDamage, id: DamageClass['id']) => shown.length === 0 || shown.includes(id);

/** The capture with only the chosen damage. Only for drawing: totals, prices and checks keep using all of it. */
export function onlyShown(capture: CameraCapture, shown: ShownDamage, keepId?: string | null): CameraCapture {
  if (shown.length === 0) return capture;
  const defects = capture.defects.filter((d) => d.id === keepId || isShown(shown, classOf(d.type).id));
  // Rust patches and panels are drawn from the rust scan, so they follow the same choice.
  const rust = isShown(shown, 'rust') || defects.some((d) => d.type === 'RUST');
  return { ...capture, defects, rustScan: rust ? capture.rustScan : undefined };
}

/** Chooses which damage the photo shows: everything, one kind, or several. */
export function DamageFilter({ defects, shown, onChange }: { defects: DefectItem[]; shown: ShownDamage; onChange: (shown: ShownDamage) => void }) {
  const count = (id: DamageClass['id']) => defects.filter((d) => classOf(d.type).id === id).length;
  const classes = count('other') > 0 || shown.includes('other') ? [...DAMAGE_CLASSES, OTHER_CLASS] : DAMAGE_CLASSES;
  const toggle = (id: DamageClass['id']) => {
    const next = shown.includes(id) ? shown.filter((s) => s !== id) : [...shown, id];
    onChange(next.length === classes.length ? [] : next);
  };
  const chip = (on: boolean) =>
    `inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-sm transition-colors ${on ? 'border-harbor bg-harbor-50 font-semibold text-harbor' : 'border-line-strong text-ink-2 hover:border-harbor hover:text-ink'}`;
  return (
    <div role="group" aria-label="Damage shown on the photo" className="no-print flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-sm text-ink-2">Show</span>
      <button type="button" aria-pressed={shown.length === 0} onClick={() => onChange([])} className={chip(shown.length === 0)}>All</button>
      {classes.map((c) => (
        <button key={c.id} type="button" aria-pressed={shown.includes(c.id)} onClick={() => toggle(c.id)} className={chip(shown.includes(c.id))}>
          <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: classColor(c) }} />
          {c.label}
          {count(c.id) > 0 && <span className="text-xs font-normal tabular-nums opacity-80">{count(c.id)}</span>}
        </button>
      ))}
    </div>
  );
}
