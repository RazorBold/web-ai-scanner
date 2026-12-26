import type { Role } from '@/lib/auth';
import { SaveError } from '@/lib/inspections';

/* Akun operator dan supervisor. Hanya admin yang bisa membaca dan mengubahnya; backend memeriksanya lagi. */

export interface Account {
  id: string;
  username: string;
  name: string;
  active: boolean;
  roles: Role[];
  /** Akun pemindai CCTV tidak punya password. */
  canSignIn: boolean;
}

export interface NewAccount {
  name: string;
  username: string;
  role: 'OPERATOR' | 'SUPERVISOR';
  password: string;
}

export const USERNAME = /^[a-z0-9._-]{3,40}$/;
export const PASSWORD_MIN = 12;

interface Row {
  id: string;
  login_key: string;
  display_name: string;
  active: boolean;
  roles: string[];
  can_sign_in: boolean;
}

const ROLE: Record<string, Role> = { ADMIN: 'Admin', SUPERVISOR: 'Supervisor', OPERATOR: 'Operator' };

const FAILURE: Record<number, string> = {
  401: 'Your session has ended. Sign in again.',
  403: 'Only an admin can manage accounts.',
  404: 'This account cannot be changed here.',
  409: 'That username is already taken. Choose another one.',
  422: `Check the name and username, and use a password of at least ${PASSWORD_MIN} characters.`,
};

async function call(path: string, body?: unknown): Promise<Account[]> {
  const res = await fetch(`/api/data/accounts${path}`, body === undefined
    ? { cache: 'no-store' }
    : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  if (!res?.ok) throw new SaveError(res ? (FAILURE[res.status] ?? `The server returned an error (${res.status}).`) : 'The server could not be reached.');
  return ((await res.json()) as Row[]).map((r) => ({
    id: r.id, username: r.login_key, name: r.display_name, active: r.active, canSignIn: r.can_sign_in,
    roles: r.roles.map((code) => ROLE[code]).filter(Boolean),
  }));
}

/* Setiap perubahan mengembalikan daftar akun terbaru. */
export const fetchAccounts = () => call('');
export const addAccount = (a: NewAccount) => call('', { display_name: a.name, login: a.username, role: a.role, password: a.password });
export const setAccountActive = (id: string, active: boolean) => call(`/${id}/status`, { active });
export const resetPassword = (id: string, password: string) => call(`/${id}/password`, { password });
