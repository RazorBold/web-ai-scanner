'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  Bell,
  Camera,
  ClipboardCheck,
  CloudCog,
  FileText,
  GitCompare,
  History,
  LogOut,
  Menu,
  Server,
  Upload,
  X,
} from 'lucide-react';
import { useScanner } from '@/context/ScannerContext';
import { ContainerMark, RiskChip } from '@/components/ui';
import { DATASET_CREDIT } from '@/lib/dataset-captures';
import { signOut, useSession } from '@/lib/auth';

const NAV_ITEMS = [
  { href: '/', label: 'Gate inspection', icon: Activity },
  { href: '/review', label: 'Final check', icon: ClipboardCheck },
  { href: '/streams', label: 'Cameras', icon: Camera },
  { href: '/compare', label: 'Entry vs exit', icon: GitCompare },
  { href: '/history', label: 'History', icon: History },
  { href: '/reports', label: 'Survey reports', icon: FileText },
  { href: '/scan', label: 'Upload photos', icon: Upload },
  { href: '/sync', label: 'Sync & rates', icon: CloudCog },
];

function isActive(pathname: string, href: string) {
  return href === '/' ? pathname === '/' : pathname.startsWith(href);
}

/** Telkom Indonesia symbol. */
function Mark() {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/brand/telkom-mark.png" alt="Telkom Indonesia" width={36} height={35} className="w-9 h-auto shrink-0" />
  );
}

function Footer() {
  return (
    <footer className="no-print border-t border-line bg-paper">
      <div className="max-w-[1680px] mx-auto px-4 md:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <span className="text-xs text-ink-3">© 2026 Telkom Indonesia</span>
        <div className="text-xs text-ink-3">
          <a href={DATASET_CREDIT.url} target="_blank" rel="noreferrer" className="hover:text-harbor">
            Demo photos: {DATASET_CREDIT.name}, Roboflow Universe, {DATASET_CREDIT.license}
          </a>
        </div>
      </div>
    </footer>
  );
}

function NavLinks({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  return (
    <>
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = isActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            className={`relative flex items-center gap-3 h-10 px-3 rounded-md text-[15px] transition-colors ${
              active
                ? 'bg-harbor-50 text-harbor font-semibold'
                : 'text-ink-2 font-medium hover:bg-yard hover:text-ink'
            }`}
          >
            {active && (
              <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-harbor" />
            )}
            <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={active ? 2.25 : 1.75} />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    alerts,
    unreadAlertsCount,
    markAlertRead,
    markAllAlertsRead,
    setActiveInspectionId,
    deploymentMode,
  } = useScanner();

  const session = useSession();
  const isLogin = pathname === '/login';
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (!alertsOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setAlertsOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [alertsOpen]);

  const handleAlertClick = (alertId: string, inspectionId: string) => {
    markAlertRead(alertId);
    setActiveInspectionId(inspectionId);
    setAlertsOpen(false);
    router.push('/');
  };

  const current = NAV_ITEMS.find((n) => isActive(pathname, n.href));

  // Everything except the sign-in page needs a signed-in user.
  useEffect(() => {
    if (!isLogin && session === null) router.replace('/login');
  }, [isLogin, session, router]);

  if (isLogin) return <>{children}</>;
  // Not known yet (first paint) or on the way to /login: keep the page in the tree so Next.js can
  // still prerender and validate it, but hidden and inert so nothing flashes or takes focus.
  if (!session) {
    return (
      <div className="min-h-screen bg-yard">
        <div className="invisible" aria-hidden="true" inert>
          {children}
        </div>
      </div>
    );
  }

  const handleSignOut = () => {
    signOut();
    router.replace('/login');
  };

  return (
    <div className="min-h-screen flex bg-yard text-ink">
      {/* Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-60 lg:flex-col lg:fixed lg:inset-y-0 bg-paper border-r border-line z-30">
        <div className="h-16 px-5 flex items-center gap-3">
          <Mark />
          <div className="leading-tight">
            <div className="font-display text-lg font-bold text-ink">Web AI Scanner</div>
            <div className="text-xs text-ink-3">Container damage detection</div>
          </div>
        </div>

        <nav className="flex-1 px-3 pt-4 space-y-1" aria-label="Main">
          <NavLinks pathname={pathname} />
        </nav>

        <div className="m-3 p-3 rounded-lg bg-yard">
          <div className="flex items-center gap-2 text-xs text-ink-3">
            <Server className="w-3.5 h-3.5" />
            Running on
          </div>
          <div className="mt-0.5 text-sm font-semibold text-ink">{deploymentMode}</div>
          <div className="mt-3 pt-3 border-t border-line flex items-center justify-between text-xs text-ink-3">
            <span className="truncate">
              <span className="block text-ink font-medium truncate">{session.name}</span>
              {session.role}
            </span>
            <button
              type="button"
              onClick={handleSignOut}
              className="shrink-0 inline-flex items-center gap-1 h-7 px-2 rounded-md text-ink-2 hover:bg-paper hover:text-stop transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          </div>
        </div>
      </aside>

      {/* Main column */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0">
        <header className="no-print h-16 bg-paper/90 backdrop-blur border-b border-line px-4 md:px-6 flex items-center justify-between sticky top-0 z-20">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden -ml-1 p-2 rounded-md text-ink-2 hover:bg-yard"
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <span className="lg:hidden"><Mark /></span>
            <span className="hidden sm:inline font-display text-xl font-semibold text-ink">
              {current?.label}
            </span>
            <span className="hidden md:inline-flex items-center gap-1.5 ml-2 text-sm text-ink-3">
              <span className="w-2 h-2 rounded-full bg-ok" />
              Gate 01 cameras live
            </span>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setAlertsOpen(true)}
              className="relative h-9 px-3 inline-flex items-center gap-2 rounded-md border border-line text-ink-2 hover:border-harbor hover:text-harbor transition-colors"
              aria-label={`Alerts, ${unreadAlertsCount} unread`}
            >
              <Bell className="w-[18px] h-[18px]" />
              {unreadAlertsCount > 0 && (
                <span className="min-w-5 h-5 px-1.5 rounded-full bg-signal text-white text-xs font-bold flex items-center justify-center">
                  {unreadAlertsCount}
                </span>
              )}
            </button>
          </div>
        </header>

        {mobileMenuOpen && (
          <nav className="no-print lg:hidden bg-paper border-b border-line px-3 py-3 space-y-1" aria-label="Main">
            <NavLinks pathname={pathname} onNavigate={() => setMobileMenuOpen(false)} />
          </nav>
        )}

        <main className="flex-1 px-4 py-5 md:px-6 md:py-6 max-w-[1680px] w-full mx-auto">
          {children}
        </main>
        <Footer />
      </div>

      {/* Alerts drawer */}
      {alertsOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex justify-end bg-ink/30"
          onClick={() => setAlertsOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="alerts-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-paper h-full flex flex-col shadow-[-12px_0_40px_rgba(14,34,64,0.12)]"
          >
            <div className="h-16 px-5 border-b border-line flex items-center justify-between">
              <h2 id="alerts-title" className="font-display text-xl font-semibold">
                Alerts
              </h2>
              <div className="flex items-center gap-1">
                {unreadAlertsCount > 0 && (
                  <button type="button" onClick={markAllAlertsRead} className="px-2.5 h-8 rounded-md text-sm font-medium text-harbor hover:bg-harbor-50">
                    Mark all as read
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAlertsOpen(false)}
                  className="p-2 rounded-md text-ink-3 hover:bg-yard hover:text-ink"
                  aria-label="Close alerts"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <ul className="flex-1 overflow-y-auto divide-y divide-line">
              {alerts.map((alert) => (
                <li key={alert.id}>
                  <button
                    type="button"
                    onClick={() => handleAlertClick(alert.id, alert.inspectionId)}
                    className="relative w-full text-left px-5 py-4 hover:bg-yard transition-colors"
                  >
                    {!alert.read && (
                      <span className="absolute left-2 top-5 w-1.5 h-1.5 rounded-full bg-signal" aria-label="Unread" />
                    )}
                    <div className="flex items-center justify-between gap-3">
                      <ContainerMark id={alert.containerId} size="sm" />
                      <RiskChip risk={alert.riskLevel} short />
                    </div>
                    <div className={`mt-1.5 text-[15px] ${alert.read ? 'text-ink-2' : 'font-semibold text-ink'}`}>
                      {alert.title}
                    </div>
                    <p className="mt-0.5 text-sm text-ink-2 leading-relaxed">{alert.description}</p>
                    <div className="mt-2 flex items-center justify-between text-xs text-ink-3">
                      <span>{alert.gateName}</span>
                      <span>{alert.timestamp}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
