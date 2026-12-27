'use client';

import React, { useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { ask } from '@/components/Dialog';
import { Box, Chip, Loading, Notice, PageHeader, btn, field, table } from '@/components/ui';
import {
  PASSWORD_MIN, USERNAME, addAccount, fetchAccounts, resetPassword, setAccountActive, type Account, type NewAccount,
} from '@/lib/accounts';
import { useSession } from '@/lib/auth';

const EMPTY: NewAccount = { name: '', username: '', role: 'OPERATOR', password: '' };
const RIGHTS = {
  OPERATOR: 'Scans containers and corrects what the AI got wrong. Cannot approve.',
  SUPERVISOR: 'Approves and flags scans, and decides what is charged.',
};
const reason = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

type Result = { tone: 'ok' | 'error'; text: string };

export default function AccountsPage() {
  const session = useSession();
  if (session === undefined) return <Loading label="Loading accounts" />;
  if (!session?.roles.includes('Admin')) return <Notice tone="info">Only an admin can manage accounts.</Notice>;
  return <Accounts me={session.id} />;
}

function Accounts({ me }: { me: string }) {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [resetting, setResetting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let here = true;
    fetchAccounts().then((list) => here && setAccounts(list), (e) => here && setResult({ tone: 'error', text: reason(e) }));
    return () => { here = false; };
  }, []);

  /** Runs one change, and says how it went. */
  const run = async (change: () => Promise<Account[]>, done: string) => {
    setBusy(true);
    setResult(null);
    try {
      setAccounts(await change());
      setResult({ tone: 'ok', text: done });
      return true;
    } catch (e) {
      setResult({ tone: 'error', text: reason(e) });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (a: Account) => {
    const sure = !a.active || await ask({
      title: `Disable ${a.name}?`,
      body: 'They are signed out at once and cannot sign in again until you enable the account. Their scans and messages stay.',
      confirm: 'Disable account',
    });
    if (sure) await run(() => setAccountActive(a.id, !a.active), a.active ? `${a.name} can no longer sign in.` : `${a.name} can sign in again.`);
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Accounts" description="Add operators and supervisors, and decide who can sign in." />
      {result && <Notice tone={result.tone}>{result.text}</Notice>}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Box title={accounts ? `People (${accounts.length})` : 'People'} bodyClassName="p-0">
          {!accounts && <p className="p-4 text-sm text-ink-2">{result ? 'The accounts could not be loaded.' : 'Loading accounts'}</p>}
          {accounts && (
            <div className={table.wrap}>
              <table className={table.base}>
                <thead className={table.head}><tr><th>Name</th><th className="hidden sm:table-cell">Role</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
                <tbody className={table.body}>
                  {accounts.map((a) => {
                    const managed = a.canSignIn && a.id !== me && !a.roles.includes('Admin');
                    return (
                      <React.Fragment key={a.id}>
                        <tr>
                          <td><div className="font-semibold text-ink">{a.name}</div><div className="text-xs text-ink-3">{a.username}<span className="sm:hidden">, {a.roles.join(', ')}</span></div></td>
                          <td className="hidden sm:table-cell">{a.roles.join(', ')}</td>
                          <td>{!a.canSignIn ? <Chip tone="idle">Automatic</Chip> : a.active ? <Chip tone="ok">Active</Chip> : <Chip tone="stop">Disabled</Chip>}</td>
                          <td className="text-right sm:whitespace-nowrap">
                            {managed ? (
                              <>
                                <button type="button" disabled={busy} aria-expanded={resetting === a.id} onClick={() => setResetting(resetting === a.id ? null : a.id)} className={btn.ghost}>Reset password</button>
                                <button type="button" disabled={busy} onClick={() => toggle(a)} className={btn.ghost}>{a.active ? 'Disable' : 'Enable'}</button>
                              </>
                            ) : (
                              <span className="text-xs text-ink-3">{a.id === me ? 'You' : a.canSignIn ? 'Changed on the server' : 'CCTV scanner'}</span>
                            )}
                          </td>
                        </tr>
                        {managed && resetting === a.id && (
                          <tr>
                            <td colSpan={4}>
                              <ResetForm account={a} busy={busy} onSave={async (password) => {
                                if (await run(() => resetPassword(a.id, password), `The password of ${a.name} is changed. Give them the new one in person.`)) setResetting(null);
                              }} />
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Box>
        <AddForm busy={busy} onAdd={(a) => run(() => addAccount(a), `${a.name} can now sign in as ${a.username}. Give them the password in person.`)} />
      </div>
    </div>
  );
}

function Password({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const [show, setShow] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-ink">Password</label>
      <div className="flex gap-2">
        <input id={id} type={show ? 'text' : 'password'} autoComplete="new-password" maxLength={200} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={`${id}-hint`} className={field} />
        <button type="button" onClick={() => setShow((v) => !v)} className={btn.secondary}>{show ? 'Hide' : 'Show'}</button>
      </div>
      <p id={`${id}-hint`} className="mt-1 text-xs text-ink-3">At least {PASSWORD_MIN} characters.</p>
    </div>
  );
}

function ResetForm({ account, busy, onSave }: { account: Account; busy: boolean; onSave: (password: string) => void }) {
  const [password, setPassword] = useState('');
  return (
    <form className="max-w-sm space-y-3" onSubmit={(e) => { e.preventDefault(); onSave(password); }}>
      <p className="text-sm text-ink-2">Set a new password for {account.name}. They are signed out everywhere.</p>
      <Password id={`reset-${account.id}`} value={password} onChange={setPassword} />
      <button type="submit" disabled={busy || password.length < PASSWORD_MIN} className={btn.primary}>Save password</button>
    </form>
  );
}

function AddForm({ busy, onAdd }: { busy: boolean; onAdd: (a: NewAccount) => Promise<boolean> }) {
  const [form, setForm] = useState(EMPTY);
  const set = (part: Partial<NewAccount>) => setForm((f) => ({ ...f, ...part }));
  const badUsername = form.username !== '' && !USERNAME.test(form.username);
  const ready = form.name.trim() !== '' && USERNAME.test(form.username) && form.password.length >= PASSWORD_MIN;
  return (
    <Box title="Add an account">
      <form className="space-y-4" autoComplete="off" onSubmit={async (e) => { e.preventDefault(); if (await onAdd({ ...form, name: form.name.trim() })) setForm(EMPTY); }}>
        <div>
          <label htmlFor="new-name" className="mb-1.5 block text-sm font-medium text-ink">Full name</label>
          <input id="new-name" maxLength={80} value={form.name} onChange={(e) => set({ name: e.target.value })} className={field} />
        </div>
        <div>
          <label htmlFor="new-username" className="mb-1.5 block text-sm font-medium text-ink">Username</label>
          <input id="new-username" autoCapitalize="none" spellCheck={false} maxLength={40} value={form.username} onChange={(e) => set({ username: e.target.value.toLowerCase() })} aria-invalid={badUsername} aria-describedby="new-username-hint" className={field} />
          <p id="new-username-hint" className={`mt-1 text-xs ${badUsername ? 'text-stop' : 'text-ink-3'}`}>3 to 40 letters, numbers, dots, dashes, or underscores. No spaces.</p>
        </div>
        <div>
          <label htmlFor="new-role" className="mb-1.5 block text-sm font-medium text-ink">Role</label>
          <select id="new-role" value={form.role} onChange={(e) => set({ role: e.target.value as NewAccount['role'] })} aria-describedby="new-role-hint" className={field}>
            <option value="OPERATOR">Operator</option>
            <option value="SUPERVISOR">Supervisor</option>
          </select>
          <p id="new-role-hint" className="mt-1 text-xs text-ink-3">{RIGHTS[form.role]}</p>
        </div>
        <Password id="new-password" value={form.password} onChange={(password) => set({ password })} />
        <button type="submit" disabled={busy || !ready} className={`${btn.primary} w-full`}><UserPlus className="h-4 w-4" aria-hidden="true" />Add account</button>
      </form>
    </Box>
  );
}
