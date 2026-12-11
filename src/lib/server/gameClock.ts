import type { PieceColor } from '@/types/game';

interface ClockRow {
  initial_time_sec?: number | null;
  increment_sec?: number | null;
  white_time_ms?: number | null;
  black_time_ms?: number | null;
  last_move_at?: string | null;
  created_at?: string | null;
}

export interface ClockReading {
  /** Time on `color`'s clock now, before any lag credit. May be negative. */
  remainingMs: number;
  /** How long `color` has been thinking since the last move (or game start). */
  elapsedMs: number;
}

/**
 * Reads the clock of the side to move from a `games` row. Null for an
 * untimed game. Shared by the move and claim-timeout routes so both agree
 * on when a flag falls.
 */
export function readClock(game: ClockRow, color: PieceColor, now: number): ClockReading | null {
  if (game.initial_time_sec == null || game.increment_sec == null) return null;
  const startedAt = game.last_move_at ?? game.created_at;
  // Every real row has created_at; without either, count no time as used.
  const elapsedMs = startedAt ? Math.max(0, now - new Date(startedAt).getTime()) : 0;
  const stored = color === 'white' ? game.white_time_ms : game.black_time_ms;
  return { remainingMs: (stored ?? game.initial_time_sec * 1000) - elapsedMs, elapsedMs };
}
