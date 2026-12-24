import Link from 'next/link';
import { PageHeader, btn, panel } from '@/components/ui';

export default function CamerasPage() {
  return (
    <div className="space-y-5">
      <PageHeader title="Cameras" description="Live view of the gate cameras." />
      <div className={`${panel} px-6 py-14 text-center`}>
        <p className="font-display text-xl font-semibold text-ink">No cameras connected</p>
        <p className="mt-1 mb-5 text-sm text-ink-2">Until a camera is connected, add container photos by hand.</p>
        <Link href="/scan" className={btn.primary}>Upload photos</Link>
      </div>
    </div>
  );
}
