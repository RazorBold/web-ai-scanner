'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { btn } from '@/components/ui';

/* Pengganti window.confirm: `if (await ask({...}))`. DialogHost dipasang sekali di AppShell. */

interface Question {
  title: string;
  body: string;
  /** What the button does, for example "Approve scan". */
  confirm: string;
}

let current: (Question & { answer: (yes: boolean) => void }) | null = null;
const listeners = new Set<() => void>();
const show = (next: typeof current) => {
  current = next;
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function ask(question: Question): Promise<boolean> {
  current?.answer(false);
  const from = document.activeElement;
  return new Promise((resolve) =>
    show({
      ...question,
      answer: (yes) => {
        show(null);
        resolve(yes);
        if (from instanceof HTMLElement) from.focus();
      },
    }),
  );
}

export function DialogHost() {
  const question = useSyncExternalStore(subscribe, () => current, () => null);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (question) ref.current?.showModal();
  }, [question]);
  // Leaving the page answers no, so nothing waits forever.
  useEffect(() => () => current?.answer(false), []);

  if (!question) return null;
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby="dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        question.answer(false);
      }}
      onClick={(e) => e.target === e.currentTarget && question.answer(false)}
    >
      <div className="p-5">
        <h2 id="dialog-title" className="font-display text-xl font-semibold">{question.title}</h2>
        <p className="mt-2 text-sm text-ink-2">{question.body}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" autoFocus onClick={() => question.answer(false)} className={btn.secondary}>Cancel</button>
          <button type="button" onClick={() => question.answer(true)} className={btn.primary}>{question.confirm}</button>
        </div>
      </div>
    </dialog>
  );
}
