'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Loader2, Lock, User } from 'lucide-react';
import { TelkomLogo, ThemeToggle } from '@/components/Theme';
import { signIn, useSession } from '@/lib/auth';

const input =
  'w-full h-11 pl-10 pr-3 rounded-lg bg-paper border border-line-strong text-[15px] text-ink placeholder:text-ink-3 focus:outline-none focus:border-harbor focus:ring-4 focus:ring-harbor-100 transition-shadow';

export default function LoginPage() {
  const router = useRouter();
  const session = useSession();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);

  useEffect(() => {
    if (session) router.replace('/');
  }, [session, router]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!username.trim() || !password) {
      setError('Enter your username and password.');
      return;
    }
    setBusy(true);
    const result = await signIn(username, password, remember);
    setBusy(false);
    if (result === 'invalid') setError('That username and password do not match. Check them and try again.');
    else if (result === 'wait') setError('Too many failed attempts for this account. Wait five minutes, then try again.');
    if (result === 'error') setError('Sign-in is unavailable right now. Try again in a moment.');
  };

  return (
    <main className="relative min-h-screen overflow-hidden bg-yard">
      {/* The gate portal photo; the open sky on its left holds the form. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/login-gate.jpg"
        alt=""
        className="absolute inset-0 w-full h-full object-cover object-[68%_center] login-photo"
      />
      <div className="absolute inset-0 bg-yard/80 lg:bg-transparent lg:bg-linear-to-r lg:from-yard lg:from-25% lg:via-yard/50 lg:via-48% lg:to-transparent lg:to-65%" />

      <div className="relative min-h-screen flex flex-col px-6 sm:px-12 lg:px-20 py-8">
        <header className="flex items-start justify-between">
          <TelkomLogo className="h-[74px]" />
          <ThemeToggle />
        </header>

        <div className="flex-1 flex items-center py-10">
          <section className="panel w-full max-w-[420px] p-8 shadow-2xl shadow-black/30">
            <div className="leading-tight">
              <h1 className="font-display text-[2rem] font-bold text-ink">Web AI Scanner</h1>
              <p className="text-sm text-ink-3">Container damage detection</p>
            </div>

            <p className="mt-6 text-[15px] text-ink-2">Sign in to inspect containers at the gate.</p>

            <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
              <div>
                <label htmlFor="username" className="block mb-1.5 text-sm font-medium text-ink">Username</label>
                <div className="relative">
                  <User className="w-[18px] h-[18px] text-ink-3 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="username"
                    autoComplete="username"
                    autoFocus
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Your username"
                    className={input}
                    aria-invalid={Boolean(error)}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="password" className="block mb-1.5 text-sm font-medium text-ink">Password</label>
                <div className="relative">
                  <Lock className="w-[18px] h-[18px] text-ink-3 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={`${input} pr-11`}
                    aria-invalid={Boolean(error)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-2 rounded-md text-ink-3 hover:text-ink hover:bg-yard"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 text-sm">
                <label className="inline-flex items-center gap-2 text-ink-2 cursor-pointer">
                  <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="w-4 h-4 accent-harbor" />
                  Keep me signed in
                </label>
                <button type="button" onClick={() => setForgot((v) => !v)} className="font-medium text-harbor hover:underline">
                  Forgot password?
                </button>
              </div>

              {forgot && (
                <p className="text-sm text-ink-2 rounded-lg bg-yard px-3 py-2">
                  Ask your terminal administrator to reset it. Passwords are not sent by email.
                </p>
              )}

              {error && (
                <p role="alert" className="text-sm text-stop rounded-lg bg-stop-50 px-3 py-2">{error}</p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 rounded-lg btn-primary text-[15px] font-semibold disabled:opacity-70 inline-flex items-center justify-center gap-2"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                {busy ? 'Signing in' : 'Sign in'}
              </button>
            </form>

          </section>
        </div>

        <footer className="text-xs text-ink-2">© 2026 Telkom Indonesia</footer>
      </div>
    </main>
  );
}
