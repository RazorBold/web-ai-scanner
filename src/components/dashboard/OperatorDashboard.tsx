'use client';

import Link from 'next/link';
import { Upload } from 'lucide-react';
import { useScanner } from '@/context/ScannerContext';
import { PageHeader, Stat, btn } from '@/components/ui';
import { Figures, GateCameras, TaskList, WhenLoaded, isToday, type Task } from '@/components/dashboard/parts';
import { useSession } from '@/lib/auth';
import { approvalQueue } from '@/lib/pairing';

/** The operator's work: correct what the AI got wrong, then hand it to a supervisor. */
export function OperatorDashboard() {
  const session = useSession();
  const { inspections } = useScanner();
  const { waiting, unread, flagged } = approvalQueue(inspections, session);
  const ready = waiting.filter((s) => !unread.includes(s));
  const today = inspections.filter((s) => s.surveyedAt && isToday(s.surveyedAt)).length;

  const fix: Task[] = [
    ...flagged.map((scan) => ({ scan, why: <span className="text-stop">Flagged by {scan.reviewedBy}. Check the photos and correct it.</span> })),
    ...unread.map((scan) => ({ scan, why: scan.containerId ? 'The check digit does not match. Compare the number with the rear photo.' : 'The number was not read. Fill it in from the rear photo.' })),
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="Operator dashboard" description="Correct what the AI got wrong. A supervisor approves the scan afterwards.">
        <Link href="/scan" className={btn.primary}><Upload className="h-4 w-4" />Upload photos</Link>
      </PageHeader>
      <WhenLoaded>
        <Figures>
          <Stat label="To correct" tone={fix.length ? 'text-harbor' : 'text-ok'}>{fix.length}</Stat>
          <Stat label="Flagged by a supervisor">{flagged.length}</Stat>
          <Stat label="With a supervisor">{ready.length}</Stat>
          <Stat label="Scanned at the depot today">{today}</Stat>
        </Figures>
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="space-y-4">
            <TaskList primary title="Correct these" tasks={fix} action="Correct" empty="Nothing to correct." more={{ href: '/approvals', label: 'Approvals' }} />
            <TaskList
              title="Waiting for a supervisor"
              tasks={ready.map((scan) => ({ scan, why: 'You can still correct it until it is approved.' }))}
              action="Open"
              empty="None of your scans are waiting."
              more={{ href: '/approvals', label: 'Approvals' }}
            />
          </div>
          <GateCameras />
        </div>
      </WhenLoaded>
    </div>
  );
}
