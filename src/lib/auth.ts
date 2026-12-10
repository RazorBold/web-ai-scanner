'use client';

import { useSyncExternalStore } from 'react';

/**
 * Demo sign-in. There is no server yet: accounts live here and the session is
 * kept in the browser. Swap this module for the real identity provider later.
 */
export interface Session {
  username: string;
  name: string;
  role: string;
}

const ACCOUNTS: Record<string, { password: string; name: string; role: string }> = {
  admin: { password: 'admin', name: 'Administrator', role: 'Admin' },
  'andi.wijaya': { password: 'gate01', name: 'Andi Wijaya', role: 'Terminal manager' },
  'budi.santoso': { password: 'gate01', name: 'Budi Santoso', role: 'Surveyor' },
};

export const DEMO_ACCOUNT = { username: 'admin', password: 'admin' };

const KEY = 'web-ai-scanner.session';
const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cachedSession: Session | null = null;

function read(): Session | null {
  const raw = localStorage.getItem(KEY) ?? sessionStorage.getItem(KEY);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      cachedSession = raw ? (JSON.parse(raw) as Session) : null;
    } catch {
      cachedSession = null;
    }
  }
  return cachedSession;
}

function emit() {
  listeners.forEach((l) => l());
}

export function signIn(username: string, password: string, remember: boolean): Session | null {
  const user = username.trim().toLowerCase();
  const account = ACCOUNTS[user];
  if (!account || account.password !== password) return null;
  const session: Session = { username: user, name: account.name, role: account.role };
  // "Keep me signed in" survives closing the browser; otherwise only this tab session.
  (remember ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(session));
  emit();
  return session;
}

export function signOut() {
  localStorage.removeItem(KEY);
  sessionStorage.removeItem(KEY);
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

/** The signed-in user; `undefined` while it is not known yet (server render). */
export function useSession(): Session | null | undefined {
  return useSyncExternalStore(subscribe, read, () => undefined);
}
