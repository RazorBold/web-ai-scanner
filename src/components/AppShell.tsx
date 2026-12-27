'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Bell,
  Cctv,
  ChevronDown,
  ChevronsRight,
  Database,
  ClipboardCheck,
  FileText,
  GitCompare,
  History,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  RefreshCw,
  ScanSearch,
  MessageSquare,
  Tag,
  Upload,
  User,
  SlidersHorizontal,
  Users,
  VideoOff,
  X,
} from 'lucide-react';
import { useScanner, type Notice } from '@/context/ScannerContext';
import { ContainerMark, RiskChip } from '@/components/ui';
import { DialogHost } from '@/components/Dialog';
import { TelkomLogo, ThemeToggle } from '@/components/Theme';
import type { CameraStatus } from '@/lib/cameras';
import { NAV_KEY } from '@/lib/theme';
import { approvalQueue } from '@/lib/pairing';
import { signOut, useSession, type Session } from '@/lib/auth';

const NAV_ITEMS = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/inspection', label: 'Gate inspection', icon: ScanSearch },
  { href: '/review', label: 'Final check', icon: ListChecks },
  { href: '/approvals', label: 'Approvals', icon: ClipboardCheck },
  { href: '/streams', label: 'CCTV', icon: Cctv },
  { href: '/compare', label: 'Entry vs exit', icon: GitCompare },
  { href: '/history', label: 'History', icon: History },
  { href: '/reports', label: 'Survey reports', icon: FileText },
  { href: '/scan', label: 'Upload photos', icon: Upload },
  { href: '/sync', label: 'Repair rates', icon: Tag },
  { href: '/accounts', label: 'Accounts', icon: Users },
  { href: '/cameras', label: 'Camera setup', icon: SlidersHorizontal },
  { href: '/messages', label: 'Messages', icon: MessageSquare },
  { href: '/connections', label: 'Sync & rates', icon: RefreshCw },
];

const ADMIN_ONLY = ['/accounts', '/cameras'];
/** Pages an account that is only an admin has no rights for. */
const GATE_ONLY = ['/review', '/approvals', '/streams', '/scan', '/messages'];

function isActive(pathname: string, href: string) {
  return href === '/' ? pathname === '/' : pathname.startsWith(href);
}

/** What the shell really knows about the data source. */
const DATA_STATUS = {
  loading: { label: 'Loading scans', dot: 'bg-signal text-signal' },
  ready: { label: 'Database connected', dot: 'bg-ok text-ok' },
  saving: { label: 'Saving changes', dot: 'bg-signal text-signal' },
  error: { label: 'Reconnecting', dot: 'bg-stop text-stop' },
  ended: { label: 'Signed out', dot: 'bg-stop text-stop' },
};

function cameraState(cameras: CameraStatus) {
  if (!cameras.connected) return { label: 'CCTV offline', dot: 'bg-stop text-stop' };
  const live = cameras.cameras.filter((c) => c.online).length;
  const total = cameras.cameras.length;
  if (live === 0) return { label: 'No camera live', dot: cameras.cameras.some((c) => c.state === 'down') ? 'bg-stop text-stop' : 'bg-ink-3 text-ink-3' };
  return { label: `${live} of ${total} cameras live`, dot: live === total ? 'bg-ok text-ok' : 'bg-signal text-signal' };
}

/** A state in the header. Below 1280 px only the icon and its dot remain; the words are still read out. */
function StatusPill({ label, dot, icon: Icon }: { label: string; dot: string; icon: typeof Cctv }) {
  return (
    <span title={label} className="inline-flex h-9 items-center gap-2 rounded-md px-2 text-sm text-ink-2">
      <Icon className="h-5 w-5 xl:hidden" strokeWidth={1.75} aria-hidden="true" />
      <span className={`h-2 w-2 rounded-full ${dot}`} />
      <span className="sr-only xl:not-sr-only">{label}</span>
    </span>
  );
}

function toggleNav() {
  const root = document.documentElement;
  const next = root.dataset.nav === 'wide' ? 'slim' : 'wide';
  root.dataset.nav = next;
  try {
    localStorage.setItem(NAV_KEY, next);
  } catch {
    // Storage blocked: the choice lasts until the page is reloaded.
  }
}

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
        className="flex items-center gap-2.5 rounded-md p-1 text-left btn-press transition"
      >
        <span className="w-8 h-8 rounded-full bg-brand text-white flex items-center justify-center">
          <User className="w-4 h-4" />
        </span>
        <span className="hidden md:block leading-tight">
          <span className="block text-sm font-semibold max-w-40 truncate">{session.name}</span>
          <span className="block text-xs text-ink-2">{session.roles.join(', ')}</span>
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
      <div className="max-w-[1920px] mx-auto px-4 md:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <span className="text-xs text-ink-3">© 2026 Telkom Indonesia</span>
      </div>
    </footer>
  );
}

function NavLinks({ pathname, onNavigate, slim = false }: { pathname: string; onNavigate?: () => void; /** The sidebar, which can shrink to icons. */ slim?: boolean }) {
  const session = useSession();
  const { inspections } = useScanner();
  const { waiting, unread, flagged } = approvalQueue(inspections, session);
  // What this person has to act on: decide as a supervisor, correct as an operator.
  const todo = session?.supervisor ? waiting.length : flagged.length + unread.length;
  const gate = session?.roles.some((r) => r !== 'Admin');
  const admin = session?.roles.includes('Admin');
  const items = NAV_ITEMS.filter((n) => (ADMIN_ONLY.includes(n.href) ? admin : gate || !GATE_ONLY.includes(n.href)));
  return (
    <ul className="space-y-0.5">
      {items.map((item) => {
        const Icon = item.icon;
        const active = isActive(pathname, item.href);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? 'page' : undefined}
              className={`relative flex h-10 items-center gap-3 rounded-md px-3.5 text-sm transition-colors ${
                active
                  ? 'bg-harbor-50 font-semibold text-ink before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-brand'
                  : 'font-medium text-ink-2 hover:bg-line/50 hover:text-ink'
              }`}
            >
              <Icon className={`h-5 w-5 shrink-0 ${active ? 'text-harbor' : ''}`} strokeWidth={1.75} />
              <span className={slim ? 'side-label' : ''}>{item.label}</span>
              {item.href === '/approvals' && todo > 0 && (
                <span className={`${slim ? 'side-badge' : 'ml-auto'} flex h-5 min-w-5 items-center justify-center rounded bg-brand px-1 text-xs font-bold text-white`}>
                  {todo}
                  <span className="sr-only">{session?.supervisor ? ' waiting for approval' : ' to correct'}</span>
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    alerts,
    cameras,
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
    router.push('/inspection');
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
      <header className="no-print sticky top-0 z-30 h-16 border-b border-line bg-paper after:absolute after:-bottom-px after:left-0 after:h-px after:w-64 after:bg-brand">
        <div className="relative h-full px-4 md:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 lg:gap-4 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden -ml-1 p-2 rounded-md text-ink-2 hover:bg-yard"
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <TelkomLogo className="h-10 shrink-0" />
            <div className="hidden sm:block border-l border-line-strong pl-3 lg:pl-4 leading-tight min-w-0">
              <div className="font-display text-xl font-bold whitespace-nowrap">
                Web <span className="text-harbor">AI</span> Scanner
              </div>
              <div className="hidden lg:block text-xs text-ink-2">Container damage detection</div>
            </div>
          </div>

          <div className="flex items-center gap-2 md:gap-3">
            <div role="status" className="hidden md:flex items-center">
              <StatusPill {...DATA_STATUS[dataState]} icon={Database} />
            </div>
            {cameras && (
              <Link href="/streams" className="hidden md:flex rounded-md hover:bg-line/50">
                <StatusPill {...cameraState(cameras)} icon={Cctv} />
              </Link>
            )}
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
            {session.roles.some((r) => r !== 'Admin') && <Link href="/messages" className="icon-btn" aria-label={`Messages, ${unreadMessages} unread`}>
              <MessageSquare className="w-[18px] h-[18px]" />
              {unreadMessages > 0 && (
                <span
                  key={unreadMessages}
                  className="mark-in min-w-5 h-5 px-1.5 rounded-full bg-brand text-white text-xs font-bold flex items-center justify-center"
                >
                  {unreadMessages}
                </span>
              )}
            </Link>}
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
        <aside className="side no-print sticky top-16 z-20 hidden h-[calc(100vh-4rem)] shrink-0 flex-col justify-between border-r border-line bg-paper p-2 lg:flex">
          <nav aria-label="Main">
            <NavLinks pathname={pathname} slim />
          </nav>
          <button
            type="button"
            onClick={toggleNav}
            className="side-toggle relative flex h-10 items-center gap-3 rounded-md px-3.5 text-sm text-ink-3 hover:bg-line/50 hover:text-ink"
          >
            <ChevronsRight className="h-5 w-5 shrink-0" strokeWidth={1.75} />
            <span className="side-label">Show or hide names</span>
          </button>
        </aside>

        <div className="flex-1 min-w-0 min-h-[calc(100vh-4rem)] flex flex-col">
        <main className="flex-1 px-4 py-4 md:px-6 md:py-5 max-w-[1920px] w-full mx-auto">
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
            <div role="alert" className="no-print fade-in sticky top-20 z-20 mb-5 flex items-center justify-between gap-3 rounded-md border border-stop/40 bg-stop-50 px-4 py-2.5 text-sm text-stop">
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

      <DialogHost />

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
