'use client';

import { Moon, Sun } from 'lucide-react';
import { THEME_KEY } from '@/lib/theme';

function applyTheme(next: 'light' | 'dark') {
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // Storage blocked: the choice lasts until the page is reloaded.
  }
}

/** Switches light/dark; the new theme opens as a circle from the button. */
export function ThemeToggle({ className = '' }: { className?: string }) {
  const toggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    const root = document.documentElement;
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!document.startViewTransition || still) return applyTheme(next);

    const r = e.currentTarget.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    document
      .startViewTransition(() => applyTheme(next))
      .ready.then(() =>
        root.animate(
          { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
          { duration: 550, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', pseudoElement: '::view-transition-new(root)' },
        ),
      )
      .catch(() => undefined); // Skipped by the browser (e.g. hidden tab); the theme is already set.
  };

  return (
    <button
      type="button"
      onClick={toggle}
      title="Light or dark mode"
      aria-label="Switch between light and dark mode"
      className={`icon-btn ${className}`}
    >
      <Sun className="only-dark w-[18px] h-[18px]" />
      <Moon className="only-light w-[18px] h-[18px]" />
    </button>
  );
}

/** The wordmark is black, so dark mode swaps in a white-lettered copy. Printing always uses the original. */
export function TelkomLogo({ className = '' }: { className?: string }) {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/telkom-indonesia.png" alt="Telkom Indonesia" width={720} height={390} className={`only-light w-auto ${className}`} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/telkom-indonesia-white.png" alt="Telkom Indonesia" width={720} height={390} className={`only-dark w-auto ${className}`} />
    </>
  );
}
