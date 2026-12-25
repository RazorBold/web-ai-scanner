import React from 'react';
import Link from 'next/link';
import { ReviewStatus, RiskLevel } from '@/types/cdd';
import { validateIso6346 } from '@/lib/iso6346';

/**
 * Container number rendered the way it is painted on the door:
 * owner code, serial, and the check digit in its own box (ISO 6346).
 * The box turns signal-orange when the digit does not compute.
 */
export function ContainerMark({
  id,
  size = 'md',
}: {
  id: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const v = validateIso6346(id);
  const clean = v.normalized.replace(/\s/g, '');
  const sizes = {
    sm: { text: 'text-base', box: 'px-1 ml-1', gap: 'gap-1' },
    md: { text: 'text-2xl', box: 'px-1.5 ml-1.5', gap: 'gap-1.5' },
    lg: { text: 'text-[2.6rem] leading-none', box: 'px-2 ml-2', gap: 'gap-2.5' },
  }[size];

  if (!v.isValidFormat) {
    return (
      <span className={`font-display font-bold tracking-wide text-ink ${sizes.text}`}>{id}</span>
    );
  }

  return (
    <span
      className={`inline-flex items-baseline font-display font-bold tracking-wide text-ink ${sizes.text} ${sizes.gap}`}
      aria-label={`Container ${clean}${v.isCheckDigitValid ? '' : ', check digit does not match'}`}
    >
      <span>{clean.slice(0, 4)}</span>
      <span>{clean.slice(4, 10)}</span>
      <span
        className={`border-2 rounded-[3px] ${sizes.box} ${
          v.isCheckDigitValid ? 'border-ink' : 'border-signal text-signal-700 bg-signal-50'
        }`}
        title={
          v.isCheckDigitValid
            ? 'Check digit matches'
            : `Check digit should be ${v.expectedCheckDigit}`
        }
      >
        {clean[10]}
      </span>
    </span>
  );
}

const RISK_STYLE: Record<RiskLevel, string> = {
  CRITICAL: 'bg-brand text-white ring-2 ring-harbor/50',
  HIGH: 'bg-brand text-white',
  MEDIUM: 'bg-harbor-50 text-harbor-700 ring-1 ring-inset ring-harbor/40',
  LOW: 'bg-ok-50 text-ok ring-1 ring-inset ring-ok/25',
};

const RISK_LABEL: Record<RiskLevel, string> = {
  CRITICAL: 'Critical risk',
  HIGH: 'High risk',
  MEDIUM: 'Medium risk',
  LOW: 'Low risk',
};

export function RiskChip({ risk, short = false }: { risk: RiskLevel; short?: boolean }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold whitespace-nowrap ${RISK_STYLE[risk]}`}
    >
      {short ? risk.charAt(0) + risk.slice(1).toLowerCase() : RISK_LABEL[risk]}
    </span>
  );
}

const STATUS_STYLE: Record<ReviewStatus, { dot: string; text: string }> = {
  'To Be Reviewed': { dot: 'bg-signal', text: 'text-ink' },
  Approved: { dot: 'bg-ok', text: 'text-ok' },
  Flagged: { dot: 'bg-stop', text: 'text-stop' },
};

export function StatusTag({ status }: { status: ReviewStatus }) {
  const s = STATUS_STYLE[status];
  return (
    <span className={`inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap ${s.text}`}>
      <span className={`w-2 h-2 rounded-full ${s.dot} ${status === 'To Be Reviewed' ? 'text-signal live-dot' : ''}`} />
      {status === 'To Be Reviewed' ? 'Needs review' : status}
    </span>
  );
}

export function PageHeader({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl">
        <h1 className="font-display text-3xl font-semibold text-ink">{title}</h1>
        {description && <p className="mt-1 text-[15px] text-ink-2">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export const btn = {
  primary:
    'inline-flex items-center justify-center gap-2 px-3.5 h-9 rounded-md btn-primary text-sm font-semibold disabled:opacity-60',
  secondary:
    'inline-flex items-center justify-center gap-2 px-3.5 h-9 rounded-md bg-paper text-ink text-sm font-medium border border-line-strong hover:border-harbor hover:text-harbor transition btn-press disabled:opacity-50 disabled:pointer-events-none',
  ghost:
    'inline-flex items-center justify-center gap-1.5 px-2.5 h-8 rounded-md text-sm font-medium text-ink-2 hover:bg-harbor-50 hover:text-harbor transition btn-press',
};

const fieldBase =
  'h-9 px-3 rounded-md bg-paper border border-line-strong text-sm text-ink placeholder:text-ink-3 focus:outline-none focus:border-harbor focus:ring-2 focus:ring-harbor-100 transition-[border-color,box-shadow]';

/** Full-width input/select. */
export const field = `w-full ${fieldBase}`;
/** Select or input that sizes to its content (toolbars, filter rows). */
export const fieldInline = fieldBase;

export const panel = 'panel';

/**
 * The one container pattern for workspace sections: a 48px header strip
 * (title left, optional controls right) over a body. Every box shares the
 * same header height so columns line up side by side.
 */
export function Box({
  title,
  action,
  children,
  className = '',
  bodyClassName = 'p-4',
  id,
}: {
  title: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
}) {
  return (
    <section id={id} className={`${panel} overflow-hidden scroll-mt-20 ${className}`}>
      <header className="panel-head h-12 pr-4 flex items-center justify-between gap-3 border-b border-line">
        <h2 className="text-[15px] font-semibold text-ink truncate">{title}</h2>
        {action && <div className="flex items-center gap-2 shrink-0">{action}</div>}
      </header>
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

/** Shown in place of a page that needs scans while there are none to show. */
export function NoScans({ state }: { state: 'loading' | 'ready' | 'error' | 'ended' }) {
  if (state === 'loading') return <p className="p-6 text-ink-3">Loading scans…</p>;
  if (state !== 'ready') return null; // The shell already shows the error.
  return (
    <div className={`${panel} px-6 py-14 text-center`}>
      <p className="font-display text-xl font-semibold text-ink">No scans yet</p>
      <p className="mt-1 mb-5 text-sm text-ink-2">Scan a container and it will show up here.</p>
      <Link href="/scan" className={btn.primary}>Upload photos</Link>
    </div>
  );
}
