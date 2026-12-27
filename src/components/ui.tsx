import React from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, CircleAlert, Info } from 'lucide-react';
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
      <span className={`font-display font-bold tracking-wide text-ink ${sizes.text}`}>{id || 'Number not read'}</span>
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
  MEDIUM: 'bg-signal-50 text-signal-700 ring-1 ring-inset ring-signal/40',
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
        <h1 className="font-display text-2xl font-semibold text-ink">{title}</h1>
        {description && <p className="mt-1 text-sm text-ink-2">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export const btn = {
  primary:
    'inline-flex items-center justify-center gap-2 px-3.5 h-9 rounded-md btn-primary text-sm font-semibold disabled:opacity-50 disabled:pointer-events-none',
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
      <header className="min-h-12 px-4 py-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-line">
        <h2 className="text-[15px] font-semibold text-ink truncate">{title}</h2>
        {action && <div className="flex items-center gap-2 shrink-0">{action}</div>}
      </header>
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

/** One fact: its name on the left, its value on the right. Use inside a <dl>. */
export function DataRow({ label, children, strong = false }: { label: string; children: React.ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2 border-b border-line last:border-0 text-sm">
      <dt className="text-ink-3 shrink-0">{label}</dt>
      <dd className={`min-w-0 text-right text-ink break-words ${strong ? 'font-semibold' : ''}`}>{children}</dd>
    </div>
  );
}

/** A number worth reading from a distance. */
export function Stat({ label, children, note, tone = 'text-ink' }: { label: string; children: React.ReactNode; note?: React.ReactNode; tone?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-sm text-ink-3">{label}</div>
      <div className={`font-display text-2xl font-semibold tabular-nums ${tone}`}>{children}</div>
      {note}
    </div>
  );
}

/** Switches between views of the same thing. */
export function Tabs<T extends string>({ label, items, value, onChange, className = '' }: {
  label: string;
  items: { id: T; label: string; /** Things to look at behind this tab. */ count?: number }[];
  value: T;
  onChange: (id: T) => void;
  className?: string;
}) {
  return (
    <div role="tablist" aria-label={label} className={`inline-flex max-w-full overflow-x-auto rounded-md border border-line bg-yard p-0.5 ${className}`}>
      {items.map((item) => {
        const on = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(item.id)}
            className={`inline-flex h-8 flex-1 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded px-3 text-sm transition-colors ${on ? 'bg-brand font-semibold text-white' : 'text-ink-2 hover:text-ink'}`}
          >
            {item.label}
            {Boolean(item.count) && (
              <span className={`flex h-5 min-w-5 items-center justify-center rounded px-1 text-xs font-bold ${on ? 'bg-white text-brand' : 'bg-signal-50 text-signal-700'}`}>{item.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

const NOTICE = {
  warn: { icon: AlertTriangle, style: 'border-signal/40 bg-signal-50 text-signal-700' },
  error: { icon: CircleAlert, style: 'border-stop/40 bg-stop-50 text-stop' },
  ok: { icon: CheckCircle2, style: 'border-ok/40 bg-ok-50 text-ok' },
  info: { icon: Info, style: 'border-line-strong bg-yard text-ink-2' },
};

/** Something the person should know, next to what it is about. */
export function Notice({ tone = 'warn', children }: { tone?: keyof typeof NOTICE; children: React.ReactNode }) {
  const { icon: Icon, style } = NOTICE[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex items-start gap-2 rounded-md border p-3 text-sm ${style}`}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const CHIP = {
  ok: 'bg-ok-50 text-ok',
  warn: 'bg-signal-50 text-signal-700',
  stop: 'bg-stop-50 text-stop',
  ai: 'bg-ai-50 text-ai',
  idle: 'bg-yard text-ink-2 ring-1 ring-inset ring-line-strong',
};
export type Tone = keyof typeof CHIP;

export function Chip({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-semibold ${CHIP[tone]}`}>{children}</span>;
}

/** The one table look: quiet head, thin lines, and a sideways scroll on small screens. */
export const table = {
  wrap: 'relative overflow-x-auto',
  base: 'w-full text-left text-sm',
  head: 'border-b border-line bg-yard/60 text-ink-3 [&_th]:whitespace-nowrap [&_th]:px-3 [&_th]:py-2.5 [&_th]:font-medium [&_th:first-child]:pl-4 [&_th:last-child]:pr-4',
  body: 'divide-y divide-line [&_td]:px-3 [&_td]:py-3 [&_td:first-child]:pl-4 [&_td:last-child]:pr-4 [&>tr]:transition-colors [&>tr:hover]:bg-yard/60',
};

/** An empty place that says what will fill it. */
export function Empty({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className={`${panel} px-6 py-14 text-center`}>
      <p className="font-display text-xl font-semibold text-ink">{title}</p>
      {children && <p className="mt-1 text-sm text-ink-2">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/** Grey shapes in place of a page that is still loading. */
export function Loading({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="animate-pulse space-y-4">
      <div className="h-8 w-56 rounded-md bg-line" />
      <div className="h-20 rounded-[10px] bg-line/60" />
      <div className="h-80 rounded-[10px] bg-line/60" />
    </div>
  );
}

/** Shown in place of a page that needs scans while there are none to show. */
export function NoScans({ state }: { state: 'loading' | 'ready' | 'error' | 'ended' }) {
  if (state === 'loading') return <Loading label="Loading scans" />;
  if (state !== 'ready') return null; // The shell already shows the error.
  return (
    <Empty title="No scans yet" action={<Link href="/scan" className={btn.primary}>Upload photos</Link>}>
      Scan a container and it will show up here.
    </Empty>
  );
}
