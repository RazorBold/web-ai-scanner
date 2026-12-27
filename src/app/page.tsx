'use client';

import { useState } from 'react';
import { AdminDashboard } from '@/components/dashboard/AdminDashboard';
import { OperatorDashboard } from '@/components/dashboard/OperatorDashboard';
import { SupervisorDashboard } from '@/components/dashboard/SupervisorDashboard';
import { Tabs } from '@/components/ui';
import { useSession, type Role } from '@/lib/auth';

const DASHBOARD = { Admin: AdminDashboard, Supervisor: SupervisorDashboard, Operator: OperatorDashboard };

/** The first page after signing in. What it shows depends on the role. */
export default function DashboardPage() {
  const session = useSession();
  const [picked, setPicked] = useState<Role | null>(null);
  if (!session) return null;

  // Supervisor sudah boleh melakukan semua yang boleh dilakukan operator
  const roles = session.roles.filter((r) => r !== 'Operator' || !session.supervisor);
  const role = picked && roles.includes(picked) ? picked : roles[0];
  if (!role) return <p className="text-sm text-ink-2">This account has no role yet. Ask an admin.</p>;
  const Dashboard = DASHBOARD[role];
  return (
    <div className="space-y-4">
      {roles.length > 1 && <Tabs label="Dashboard" value={role} onChange={setPicked} items={roles.map((r) => ({ id: r, label: r }))} />}
      <Dashboard />
    </div>
  );
}
