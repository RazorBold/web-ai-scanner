'use client';

import { useSyncExternalStore } from 'react';

export type Role = 'Admin' | 'Supervisor' | 'Operator';

export interface Session {
  id: string;
  username: string;
  name: string;
  /** Semua peran akun ini. */
  roles: Role[];
  /** Approve, Flag, dan tagihan; backend tetap memeriksanya lagi. */
  supervisor: boolean;
}

interface MeResponse {
  id: string;
  login_key: string;
  display_name: string;
  grants: { role_code: string }[];
}

const ROLES: [string, Role][] = [['ADMIN', 'Admin'], ['SUPERVISOR', 'Supervisor'], ['OPERATOR', 'Operator']];
const listeners = new Set<() => void>();
let current: Session | null | undefined;
let loading: Promise<void> | null = null;

function update(next: Session | null) {
  current = next;
  listeners.forEach((l) => l());
}

async function load() {
  try {
    const res = await fetch('/api/auth/me', { cache: 'no-store' });
    if (!res.ok) return update(null);
    const me = (await res.json()) as MeResponse;
    const roles = ROLES.filter(([code]) => me.grants.some((g) => g.role_code === code)).map(([, role]) => role);
    update({ id: me.id, username: me.login_key, name: me.display_name, roles, supervisor: roles.includes('Supervisor') });
  } catch {
    update(null);
  }
}

export async function signIn(
  username: string,
  password: string,
  remember: boolean,
): Promise<'ok' | 'invalid' | 'wait' | 'error'> {
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ login: username, password, remember_me: remember }),
    });
    if (res.status === 401) return 'invalid';
    if (res.status === 429) return 'wait';
    if (!res.ok) return 'error';
  } catch {
    return 'error';
  }
  await load();
  return current ? 'ok' : 'error';
}

export async function signOut() {
  update(null);
  await fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (current === undefined) loading ??= load();
  return () => {
    listeners.delete(listener);
  };
}

/** Pengguna yang login; `undefined` selama belum diketahui. */
export function useSession(): Session | null | undefined {
  return useSyncExternalStore(subscribe, () => current, () => undefined);
}
