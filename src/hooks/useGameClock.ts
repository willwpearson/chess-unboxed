'use client';

import { useEffect, useRef, useState } from 'react';
import { CLAIM_RETRY_MS, flaggedSide, readClocks, type ClockTimes, type GameClockState } from '@/lib/gameClock';

/** How often a running clock redraws. */
export const CLOCK_TICK_MS = 200;

interface UseGameClockOptions {
  /** Add to Date.now() to estimate the server's time. */
  serverOffsetMs?: number;
  /**
   * Called once the side to move is far enough past zero for the server to
   * accept a timeout claim, then every CLAIM_RETRY_MS until the game ends or
   * the clock re-syncs to show time left.
   */
  onFlag?: () => void;
}

/**
 * Ticks a game's clocks from the server's stored times, counting down the
 * side to move. Display only: the server decides when a flag falls.
 * Returns both clocks in ms, or null for an untimed game.
 */
export function useGameClock(
  clock: GameClockState | null,
  { serverOffsetMs = 0, onFlag }: UseGameClockOptions = {}
): ClockTimes | null {
  const [now, setNow] = useState(() => Date.now());
  const running = clock?.status === 'in_progress' && clock.initial_time_sec != null && clock.increment_sec != null;

  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => clearInterval(id);
  }, [running]);

  const serverNow = now + serverOffsetMs;
  const flagged = clock && running ? flaggedSide(clock, serverNow) : null;

  const onFlagRef = useRef(onFlag);
  useEffect(() => {
    onFlagRef.current = onFlag;
  }, [onFlag]);

  useEffect(() => {
    if (!flagged) return;
    onFlagRef.current?.();
    const id = setInterval(() => onFlagRef.current?.(), CLAIM_RETRY_MS);
    return () => clearInterval(id);
  }, [flagged]);

  return clock ? readClocks(clock, serverNow) : null;
}
