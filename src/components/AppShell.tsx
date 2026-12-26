'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  Bell,
  Cctv,
  ChevronDown,
  ClipboardCheck,
  FileText,
  GitCompare,
  History,
  LogOut,
  Menu,
  MessageSquare,
  Tag,
  Upload,
  User,
  VideoOff,
  X,
} from 'lucide-react';
import { useScanner, type Notice } from '@/context/ScannerContext';
import { ContainerMark, RiskChip } from '@/components/ui';
import { TelkomLogo, ThemeToggle } from '@/components/Theme';
import { approvalQueue } from '@/lib/pairing';
import { signOut, useSession, type Session } from '@/lib/auth';

const NAV_ITEMS = [
  { href: '/', label: 'Gate inspection', icon: Activity },
  { href: '/approvals', label: 'Approvals', icon: ClipboardCheck },
  { href: '/streams', label: 'CCTV', icon: Cctv },
  { href: '/compare', label: 'Entry vs exit', icon: GitCompare },
  { href: '/history', label: 'History', icon: History },
  { href: '/reports', label: 'Survey reports', icon: FileText },
  { href: '/scan', label: 'Upload photos', icon: Upload },
  { href: '/sync', label: 'Repair rates', icon: Tag },
  { href: '/messages', label: 'Messages', icon: MessageSquare },
];

function isActive(pathname: string, href: string) {
  return href === '/' ? pathname === '/' : pathname.startsWith(href);
}

/** What the shell really knows about the data source; the gate cameras are not connected yet. */
const DATA_STATUS = {
  loading: { label: 'Loading scans', dot: 'bg-signal text-signal' },
  ready: { label: 'Database connected', dot: 'bg-ok text-ok' },
  saving: { label: 'Saving changes', dot: 'bg-signal text-signal' },
  error: { label: 'Reconnecting', dot: 'bg-stop text-stop' },
  ended: { label: 'Signed out', dot: 'bg-stop text-stop' },
};

function UserMenu({ session, onSignOut }: { session: Session; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className="relative"
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}
      onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`Account, ${session.name}`}
        className="flex items-center gap-3 rounded-md p-1 text-left btn-press transition"
      >
        <span className="w-10 h-10 rounded-full border-2 border-harbor bg-paper flex items-center justify-center">
          <User className="w-5 h-5" />
        </span>
        <span className="hidden md:block leading-tight">
          <span className="block text-sm font-semibold max-w-40 truncate">{session.name}</span>
          <span className="block text-xs text-ink-2">{session.role}</span>
        </span>
        <ChevronDown className={`hidden md:block w-4 h-4 transition-transform duration-300 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="drop-in absolute right-0 top-full mt-2 w-44 rounded-lg border border-line-strong bg-paper p-1 shadow-2xl">
          <button
            type="button"
            onClick={onSignOut}
            className="w-full h-10 px-3 rounded-md inline-flex items-center gap-2 text-sm text-ink-2 hover:bg-harbor-50 hover:text-harbor transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

/** A short notice that leaves by itself. Clicking it opens what it is about. */
function Toast({ notice, onOpen, onClose }: { notice: Notice; onOpen: () => void; onClose: (id: string) => void }) {
  const { id } = notice;
  useEffect(() => {
    const timer = setTimeout(() => onClose(id), 10_000);
    return () => clearTimeout(timer);
  }, [id, onClose]);
  return (
    <div className="drop-in flex items-start gap-2 rounded-lg border border-line-strong border-l-4 border-l-harbor bg-paper p-3 shadow-2xl">
      <button type="button" onClick={onOpen} className="flex-1 min-w-0 text-left">
        <span className="block font-semibold">{notice.title}</span>
        <span className="block text-sm text-ink-2 line-clamp-2 break-words">{notice.detail}</span>
      </button>
      <button type="button" onClick={() => onClose(id)} className="p-1 rounded text-ink-3 hover:text-ink" aria-label="Dismiss">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

function Footer() {
  return (
    <footer className="no-print border-t border-line">
      <div className="max-w-[1680px] mx-auto px-4 md:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <span className="text-xs text-ink-3">© 2026 Telkom Indonesia</span>
      </div>
    </footer>
  );
}

function NavLinks({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  const session = useSession();
  const { inspections } = useScanner();
  const { waiting, flagged } = approvalQueue(inspections, session);
  // What this person has to act on: decide as a supervisor, correct as an operator.
  const todo = session?.supervisor ? waiting.length : flagged.length;
  const items = NAV_ITEMS.filter((n) => n.href !== '/approvals' || session?.supervisor || session?.role === 'Operator');
  const activeIndex = items.findIndex((n) => isActive(pathname, n.href));
  return (
    <div className="relative">
      {/* One highlight that slides to the page you open. Rows are 3rem apart. */}
      {activeIndex >= 0 && (
        <span
          aria-hidden="true"
          className="btn-primary !absolute inset-x-0 top-0 h-11 rounded-md !transition-transform duration-500 ease-gate"
          style={{ transform: `translateY(${activeIndex * 3}rem)` }}
        />
      )}
      {items.map((item, i) => {
        const Icon = item.icon;
        const active = i === activeIndex;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            className={`group relative flex items-center gap-3 h-11 mb-1 px-4 rounded-md text-[15px] transition-colors duration-300 ${
              active ? 'text-white font-semibold' : 'text-ink-2 font-medium hover:bg-harbor-50 hover:text-harbor'
            }`}
          >
            <Icon
              className="w-5 h-5 shrink-0 transition-transform duration-300 ease-gate group-hover:scale-115"
              strokeWidth={active ? 2.25 : 1.75}
            />
            <span className="transition-transform duration-300 ease-gate group-hover:translate-x-1">{item.label}</span>
            {item.href === '/approvals' && todo > 0 && (
              <span
                key={todo}
                className={`mark-in ml-auto min-w-5 h-5 px-1.5 rounded-full text-xs font-bold flex items-center justify-center ${active ? 'bg-white text-brand' : 'bg-brand text-white'}`}
              >
                {todo}
                <span className="sr-only">{session?.supervisor ? ' waiting for approval' : ' to correct'}</span>
              </span>
            )}
          </Link>
        );
      })}
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    alerts,
    cameraAlerts,
    unreadAlertsCount,
    markAlertRead,
    markAllAlertsRead,
    setActiveInspectionId,
    loadState,
    saving,
    saveError,
    clearSaveError,
    notices,
    dismissNotice,
    unreadMessages,
  } = useScanner();

  const session = useSession();
  const isLogin = pathname === '/login';
  const dataState = saving ? 'saving' : loadState;
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (!alertsOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setAlertsOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [alertsOpen]);

  // The tab title shows what is waiting, for people who have another tab open.
  const waiting = session ? unreadAlertsCount + unreadMessages : 0;
  useEffect(() => {
    const title = document.title.replace(/^\(\d+\) /, '');
    document.title = waiting > 0 ? `(${waiting}) ${title}` : title;
  }, [waiting, pathname]);

  const openNotice = (notice: Notice) => {
    dismissNotice(notice.id);
    if (notice.scanId) setActiveInspectionId(notice.scanId);
    router.push(notice.href);
  };

  const handleAlertClick = (alertId: string, inspectionId: string) => {
    markAlertRead(alertId);
    setActiveInspectionId(inspectionId);
    setAlertsOpen(false);
    router.push('/');
  };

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
    <div className="min-h-screen text-ink">
      <header className="no-print sticky top-0 z-30 h-16 lg:h-22 bg-paper">
        <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
          <div className="header-slashes hidden md:block" />
          <div className="header-rail" />
        </div>

        <div className="relative h-full px-4 md:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 lg:gap-7 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden -ml-1 p-2 rounded-md text-ink-2 hover:bg-yard"
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <TelkomLogo className="h-9 lg:h-15 shrink-0" />
            <div className="hidden sm:block border-l-2 border-harbor pl-4 lg:pl-7 leading-tight min-w-0">
              <div className="font-display text-xl lg:text-3xl font-bold whitespace-nowrap">
                Web <span className="text-harbor">AI</span> Scanner
              </div>
              <div className="hidden lg:block text-sm text-ink-2">Container damage detection</div>
            </div>
          </div>

          <div className="flex items-center gap-2 md:gap-3">
            <span
              role="status"
              className="hidden xl:inline-flex items-center gap-2.5 h-10 px-4 rounded-md border border-line-strong bg-paper text-sm font-medium"
            >
              <span className={`w-2.5 h-2.5 rounded-full live-dot ${DATA_STATUS[dataState].dot}`} />
              {DATA_STATUS[dataState].label}
            </span>
            <ThemeToggle />
            <button
              type="button"
              onClick={() => setAlertsOpen(true)}
              className="icon-btn"
              aria-label={`Alerts, ${unreadAlertsCount} unread`}
            >
              <Bell className="w-[18px] h-[18px]" />
              {unreadAlertsCount > 0 && (
                <span
                  key={unreadAlertsCount}
                  className="mark-in min-w-5 h-5 px-1.5 rounded-full bg-brand text-white text-xs font-bold flex items-center justify-center"
                >
                  {unreadAlertsCount}
                </span>
              )}
            </button>
            <Link href="/messages" className="icon-btn" aria-label={`Messages, ${unreadMessages} unread`}>
              <MessageSquare className="w-[18px] h-[18px]" />
              {unreadMessages > 0 && (
                <span
                  key={unreadMessages}
                  className="mark-in min-w-5 h-5 px-1.5 rounded-full bg-brand text-white text-xs font-bold flex items-center justify-center"
                >
                  {unreadMessages}
                </span>
              )}
            </Link>
            <UserMenu session={session} onSignOut={handleSignOut} />
          </div>
        </div>

        {mobileMenuOpen && (
          <nav
            className="drop-in lg:hidden absolute inset-x-0 top-full bg-paper border-b border-line-strong px-3 py-3 shadow-2xl"
            aria-label="Main"
          >
            <NavLinks pathname={pathname} onNavigate={() => setMobileMenuOpen(false)} />
          </nav>
        )}
      </header>

      <div className="flex">
        <aside className="no-print hidden lg:block w-60 shrink-0 sticky top-22 h-[calc(100vh-5.5rem)] p-3 pr-0">
          <div className="panel relative h-full overflow-hidden">
            <div className="side-slashes absolute inset-x-0 bottom-0 h-56" aria-hidden="true" />
            <nav className="relative p-2" aria-label="Main">
              <NavLinks pathname={pathname} />
            </nav>
          </div>
        </aside>

        <div className="flex-1 min-w-0 min-h-[calc(100vh-5.5rem)] flex flex-col">
        <main className="flex-1 px-4 py-5 md:px-6 md:py-6 max-w-[1680px] w-full mx-auto">
          {loadState === 'error' && (
            <p role="alert" className="no-print mb-5 rounded-md border border-stop/30 bg-stop-50 px-4 py-2.5 text-sm text-stop">
              The server could not be reached. What you see may be out of date; the page keeps trying by itself.
            </p>
          )}
          {loadState === 'ended' && (
            <p role="alert" className="no-print mb-5 rounded-md border border-stop/30 bg-stop-50 px-4 py-2.5 text-sm text-stop">
              Your session has ended, so this page no longer updates.{' '}
              <button type="button" onClick={handleSignOut} className="font-semibold underline underline-offset-2">Sign in again</button>
            </p>
          )}
          {saveError && (
            <div role="alert" className="no-print fade-in sticky top-20 lg:top-26 z-20 mb-5 flex items-center justify-between gap-3 rounded-md border border-stop/40 bg-stop-50 px-4 py-2.5 text-sm text-stop">
              <span>
                <strong className="font-semibold">Not saved.</strong> {saveError} The page shows what is in the database.
              </span>
              <button type="button" onClick={clearSaveError} className="shrink-0 p-1 rounded hover:bg-stop/10" aria-label="Dismiss">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {children}
        </main>
        <Footer />
        </div>
      </div>

      {/* On the messages page a new message is already visible, so it needs no notice. */}
      <div className="no-print fixed bottom-4 right-4 z-40 w-[min(22rem,calc(100vw-2rem))] space-y-2" role="status">
        {notices
          .filter((n) => !(pathname === '/messages' && n.href.startsWith('/messages')))
          .map((n) => (
            <Toast key={n.id} notice={n} onOpen={() => openNotice(n)} onClose={dismissNotice} />
          ))}
      </div>

      {/* Alerts drawer */}
      {alertsOpen && (
        <div
          className="no-print fade-in fixed inset-0 z-50 flex justify-end bg-black/60"
          onClick={() => setAlertsOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="alerts-title"
            onClick={(e) => e.stopPropagation()}
            className="drawer-in w-full max-w-md bg-paper h-full flex flex-col border-l-2 border-harbor shadow-2xl"
          >
            <div className="h-16 px-5 border-b border-line flex items-center justify-between">
              <h2 id="alerts-title" className="font-display text-xl font-semibold">
                Alerts
              </h2>
              <div className="flex items-center gap-1">
                {alerts.some((a) => !a.read) && (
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
              {cameraAlerts.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => { setAlertsOpen(false); router.push('/streams'); }}
                    className="flex w-full items-start gap-3 bg-stop-50 px-5 py-4 text-left"
                  >
                    <VideoOff className="mt-0.5 h-5 w-5 shrink-0 text-stop" />
                    <span>
                      <span className="block text-[15px] font-semibold text-ink">{p.title}</span>
                      <span className="block text-sm text-ink-2">{p.detail} This stays here until it is fixed.</span>
                    </span>
                  </button>
                </li>
              ))}
              {alerts.length + cameraAlerts.length === 0 && (
                <li className="px-5 py-10 text-center text-sm text-ink-2">Nothing needs your attention.</li>
              )}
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
                      {alert.kind === 'REVIEW' && <RiskChip risk={alert.riskLevel} short />}
                    </div>
                    <div className={`mt-1.5 text-[15px] ${alert.read ? 'text-ink-2' : 'font-semibold text-ink'}`}>
                      {alert.title}
                    </div>
                    <p className="mt-0.5 text-sm text-ink-2 leading-relaxed">{alert.description}</p>
                    <div className="mt-2 flex items-center justify-between text-xs text-ink-3">
                      <span>Photos by {alert.by}</span>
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
