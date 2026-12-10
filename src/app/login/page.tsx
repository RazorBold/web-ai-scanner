'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Loader2, Lock, User } from 'lucide-react';
import { DEMO_ACCOUNT, signIn, useSession } from '@/lib/auth';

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

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!username.trim() || !password) {
      setError('Enter your username and password.');
      return;
    }
    setBusy(true);
    // A short beat so the button visibly responds; there is no network call yet.
    window.setTimeout(() => {
      const ok = signIn(username, password, remember);
      setBusy(false);
      if (!ok) setError('That username and password do not match. Check them and try again.');
    }, 450);
  };

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#e9f1fa]">
      {/* The gate portal photo; the open sky on its left holds the form. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/login-gate.jpg"
        alt=""
        className="absolute inset-0 w-full h-full object-cover object-[68%_center]"
      />
      <div className="absolute inset-0 bg-[#e9f1fa]/80 lg:bg-transparent lg:bg-[linear-gradient(90deg,#eaf2fb_0%,rgba(234,242,251,0.92)_30%,rgba(234,242,251,0.35)_48%,rgba(234,242,251,0)_62%)]" />

      <div className="relative min-h-screen flex flex-col px-6 sm:px-12 lg:px-20 py-8">
        <header>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/telkom-indonesia.png" alt="Telkom Indonesia" width={136} height={74} className="h-[74px] w-auto" />
        </header>

        <div className="flex-1 flex items-center py-10">
          <section className="login-rise w-full max-w-[420px] rounded-2xl bg-paper/95 backdrop-blur border border-white p-8 shadow-[0_30px_70px_-30px_rgba(14,34,64,0.45)]">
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
                className="w-full h-11 rounded-lg bg-harbor text-white text-[15px] font-semibold hover:bg-harbor-700 disabled:opacity-70 transition-colors inline-flex items-center justify-center gap-2"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                {busy ? 'Signing in' : 'Sign in'}
              </button>
            </form>

            <div className="mt-6 pt-5 border-t border-line flex items-center justify-between gap-3 text-sm">
              <div className="text-ink-3">
                Demo account
                <div className="text-ink font-medium">{DEMO_ACCOUNT.username} / {DEMO_ACCOUNT.password}</div>
              </div>
              <button
                type="button"
                onClick={() => { setUsername(DEMO_ACCOUNT.username); setPassword(DEMO_ACCOUNT.password); setError(''); }}
                className="px-3 h-8 rounded-md border border-line-strong text-ink font-medium hover:border-harbor hover:text-harbor transition-colors"
              >
                Fill in
              </button>
            </div>
          </section>
        </div>

        <footer className="text-xs text-ink-2">© 2026 Telkom Indonesia</footer>
      </div>
    </main>
  );
}
