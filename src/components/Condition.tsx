import { AlertTriangle, CheckCircle2, CircleHelp } from 'lucide-react';
import type { InspectionRecord, LockingBar } from '@/types/cdd';
import { SIDES } from '@/lib/damage-review';
import { BAR_STATUS, BarResult, compareCondition } from '@/lib/locking-bars';

const SIDE_LABEL = { LEFT: 'Left side', TOP: 'Roof', RIGHT: 'Right side', REAR: 'Rear end' };

const LEVEL = {
  worse: { icon: AlertTriangle, className: 'border-signal/40 bg-signal/5 text-signal-700' },
  same: { icon: CheckCircle2, className: 'border-ok/40 bg-ok/5 text-ok' },
  check: { icon: CircleHelp, className: 'border-line-strong bg-yard text-ink' },
};

const RESULT: Record<BarResult, { label: string; className: string }> = {
  NEW: { label: 'Newly bent', className: 'font-semibold text-signal-700' },
  SAME: { label: 'Same', className: 'text-ok' },
  STRAIGHT: { label: 'Now straight', className: 'text-ink' },
  CHECK: { label: 'Check it yourself', className: 'font-semibold text-ink' },
};

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Jawaban singkat: kondisinya bertambah rusak atau sama dengan scan sebelumnya. */
export function ConditionSummary({ before, after, children }: { before: InspectionRecord; after: InspectionRecord; children?: React.ReactNode }) {
  const c = compareCondition(before, after);
  const then = before.stage.toLowerCase();
  const { icon: Icon, className } = LEVEL[c.level];
  const title = {
    worse: `More damage than ${then}`,
    same: `Same as ${then}, no new damage`,
    check: 'No new damage found, but part of it needs your check',
  }[c.level];

  const notes = [
    `${count(c.newFindings, 'new finding')}, ${c.oldFindings} already there ${then}.`,
    c.uncomparedFindings > 0 && `${count(c.uncomparedFindings, 'finding')} could not be compared.`,
    c.newlyBent > 0 && `${count(c.newlyBent, 'locking bar')} newly bent.`,
    !c.bars && 'Locking bars were not checked in both scans.',
    c.bars?.length === 0 && 'No locking bars were found in the photos.',
    c.bars?.some((b) => b.result === 'CHECK') && 'Some locking bars need a manual check.',
    c.oneSided.length > 0 && `Photographed in only one of the two scans: ${c.oneSided.map((s) => SIDE_LABEL[s].toLowerCase()).join(', ')}.`,
  ].filter(Boolean);

  return (
    <div role="status" className={`break-inside-avoid rounded-lg border p-3 flex items-start gap-2.5 ${className}`}>
      <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      <div className="min-w-0">
        <p className="font-semibold">{title}</p>
        <p className="text-sm text-ink-2">{notes.join(' ')}</p>
        {children}
      </div>
    </div>
  );
}

function BarCell({ bar }: { bar?: LockingBar }) {
  if (!bar) return <span className="text-ink-3">Not seen</span>;
  return (
    <>
      <span className={`font-medium ${BAR_STATUS[bar.status].className}`}>{BAR_STATUS[bar.status].label}</span>
      <span className="text-ink-3">
        {bar.curvePercent !== null && `, curve ${bar.curvePercent.toFixed(1)}%`}
        {bar.status !== bar.aiStatus && ', set by hand'}
        <span className="block text-xs">No. {bar.photoNo} on the photo</span>
      </span>
    </>
  );
}

/** Jumlah kerusakan di setiap sisi, supaya terlihat sisi mana yang berubah. */
export function SideTable({ before, after }: { before: InspectionRecord; after: InspectionRecord }) {
  const found = (scan: InspectionRecord, side: (typeof SIDES)[number]) => {
    const { imageUrl, defects } = scan.captures[side];
    if (!imageUrl) return <span className="text-ink-3">No photo</span>;
    return defects.length === 0 ? 'No damage found' : count(defects.length, 'finding');
  };
  const { newlyBent } = compareCondition(before, after);
  return (
    <div className="break-inside-avoid">
      <h3 className="mb-2 font-semibold text-ink">Damage on each side</h3>
      <table className="w-full table-fixed text-left text-sm">
        <thead>
          <tr className="border-y border-line-strong text-ink">
            <th className="py-2 pr-3 font-semibold">Side</th>
            <th className="py-2 pr-3 font-semibold">{before.stage}</th>
            <th className="py-2 pr-3 font-semibold">{after.stage}</th>
            <th className="py-2 font-semibold">Result</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {SIDES.map((side) => {
            const both = before.captures[side].imageUrl && after.captures[side].imageUrl;
            const added = after.captures[side].defects.filter((d) => d.isNewDamage).length;
            const bent = side === 'REAR' ? newlyBent : 0;
            const worse = [added > 0 && `${added} new`, bent > 0 && `${count(bent, 'locking bar')} newly bent`].filter(Boolean).join(', ');
            const uncompared = after.captures[side].defects.some((d) => d.ageUnknown);
            return (
              <tr key={side} className="align-top">
                <th className="py-2 pr-3 font-normal text-ink-3">{SIDE_LABEL[side]}</th>
                <td className="py-2 pr-3">{found(before, side)}</td>
                <td className="py-2 pr-3">{found(after, side)}</td>
                <td className="py-2">
                  {worse ? <span className="font-semibold text-signal-700">{worse}</span>
                    : !both || uncompared ? <span className="text-ink-3">Cannot be compared</span>
                      : <span className="text-ok">No new damage</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Tiang pintu satu per satu, dari kiri ke kanan. */
export function LockingBarTable({ before, after }: { before: InspectionRecord; after: InspectionRecord }) {
  const { bars } = compareCondition(before, after);
  if (!bars?.length) return null;
  const differs = before.captures.REAR.lockingBars?.length !== after.captures.REAR.lockingBars?.length;
  return (
    <div className="break-inside-avoid">
      <h3 className="mb-2 font-semibold text-ink">Locking bars, rear doors only</h3>
      <table className="w-full table-fixed text-left text-sm">
        <thead>
          <tr className="border-y border-line-strong text-ink">
            <th className="py-2 pr-3 font-semibold">Locking bar, from the left</th>
            <th className="py-2 pr-3 font-semibold">{before.stage}</th>
            <th className="py-2 pr-3 font-semibold">{after.stage}</th>
            <th className="py-2 font-semibold">Result</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {bars.map((row, i) => (
            <tr key={i} className="align-top">
              <th className="py-2 pr-3 font-normal text-ink-3">{i + 1}</th>
              <td className="py-2 pr-3"><BarCell bar={row.before} /></td>
              <td className="py-2 pr-3"><BarCell bar={row.after} /></td>
              <td className={`py-2 ${RESULT[row.result].className}`}>{RESULT[row.result].label}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {differs && (
        <p className="mt-2 text-sm text-ink-3">
          The two photos do not show the same number of bars, so they cannot be matched one by one. Compare the rear photos.
        </p>
      )}
    </div>
  );
}
