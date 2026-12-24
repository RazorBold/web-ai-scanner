'use client';

import { useEffect, useRef, useState } from 'react';

/** Counts from the previous figure to the new one, so a change in cost is noticed. */
export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const [shown, setShown] = useState(0);
  const last = useRef(0);

  useEffect(() => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const from = last.current;
    const start = performance.now();
    let id = requestAnimationFrame(function tick(now) {
      const p = still ? 1 : Math.min(1, Math.max(0, (now - start) / 800));
      last.current = p === 1 ? value : from + (value - from) * (1 - (1 - p) ** 4);
      setShown(last.current);
      if (p < 1) id = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(id);
  }, [value]);

  return (
    <>
      <span aria-hidden="true">{format(shown)}</span>
      <span className="sr-only">{format(value)}</span>
    </>
  );
}
