'use client';

import { useCallback, useEffect, useState } from 'react';

export interface ReplayCursor {
  /** Plies played so far in the shown position: 0 = start, total = final. */
  ply: number;
  total: number;
  goTo: (ply: number) => void;
  first: () => void;
  prev: () => void;
  next: () => void;
  last: () => void;
}

export interface ReplayCursorOptions {
  /** Where the cursor sits initially and whenever `total` changes. Default 'start'. */
  startAt?: 'start' | 'end';
  /** Arrow keys / Home / End navigate. Default true. */
  keyboard?: boolean;
}

/**
 * Position cursor for stepping through a sequence of `total` moves, with
 * optional keyboard navigation. The cursor resets to `startAt` when `total`
 * changes (e.g. once the game loads), so it can never point past the end.
 */
export function useReplayCursor(total: number, { startAt = 'start', keyboard = true }: ReplayCursorOptions = {}): ReplayCursor {
  const clamp = useCallback((n: number) => Math.max(0, Math.min(total, n)), [total]);
  const [ply, setPly] = useState(startAt === 'end' ? total : 0);

  useEffect(() => {
    setPly(startAt === 'end' ? total : 0);
  }, [total, startAt]);

  const goTo = useCallback((n: number) => setPly(clamp(n)), [clamp]);
  const first = useCallback(() => setPly(0), []);
  const prev = useCallback(() => setPly((p) => clamp(p - 1)), [clamp]);
  const next = useCallback(() => setPly((p) => clamp(p + 1)), [clamp]);
  const last = useCallback(() => setPly(total), [total]);

  useEffect(() => {
    if (!keyboard) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const action = { ArrowLeft: prev, ArrowRight: next, Home: first, End: last }[e.key];
      if (action) {
        e.preventDefault();
        action();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [keyboard, first, prev, next, last]);

  return { ply, total, goTo, first, prev, next, last };
}
