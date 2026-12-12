import type { PieceColor } from '@/types/game';
import { LAG_CREDIT_CAP_MS } from '@/lib/lagCompensation';

export interface ClockRow {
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

/** A games row's clock and the fields needed to know which side is running. */
export interface GameClockState extends ClockRow {
  turn?: string | null;
  status?: string | null;
  ended_at?: string | null;
}

export interface ClockTimes {
  white: number;
  black: number;
}

/**
 * How far past zero the side to move must be before a client claims the
 * timeout. The claim route waits out LAG_CREDIT_CAP_MS; the extra margin
 * covers error in the client's estimate of server time, so a claim is
 * rarely sent early and refused.
 */
export const FLAG_CLAIM_MARGIN_MS = 250;

/** How often a client re-sends a claim while the flag stays down. */
export const CLAIM_RETRY_MS = 2_000;

function hasTimeControl(game: ClockRow): boolean {
  return game.initial_time_sec != null && game.increment_sec != null;
}

/** Picks the clock fields out of a games row (a fetched row or a Realtime payload). */
export function clockStateFromRow(row: Record<string, any>): GameClockState {
  return {
    initial_time_sec: row.initial_time_sec ?? null,
    increment_sec: row.increment_sec ?? null,
    white_time_ms: row.white_time_ms ?? null,
    black_time_ms: row.black_time_ms ?? null,
    last_move_at: row.last_move_at ?? null,
    created_at: row.created_at ?? null,
    turn: row.turn ?? null,
    status: row.status ?? null,
    ended_at: row.ended_at ?? null,
  };
}

/**
 * Both sides' clocks at server time `now`, in ms (never negative). Only the
 * side to move is running; a finished game's clock stops at `ended_at`.
 * Null for an untimed game.
 */
export function readClocks(game: GameClockState, now: number): ClockTimes | null {
  if (!hasTimeControl(game)) return null;
  const running = game.status == null || game.status === 'in_progress';
  const at = running || !game.ended_at ? now : Date.parse(game.ended_at);
  const toMove = (game.turn as PieceColor) || 'white';
  const timeOf = (color: PieceColor): number => {
    const ms =
      color === toMove
        ? readClock(game, color, at)!.remainingMs
        : ((color === 'white' ? game.white_time_ms : game.black_time_ms) ?? game.initial_time_sec! * 1000);
    return Math.max(0, ms);
  };
  return { white: timeOf('white'), black: timeOf('black') };
}

/**
 * The side whose flag has fallen far enough that the server will accept a
 * timeout claim (see /api/games/[gameId]/claim-timeout), or null.
 */
export function flaggedSide(game: GameClockState, now: number): PieceColor | null {
  if (game.status !== 'in_progress') return null;
  const toMove = (game.turn as PieceColor) || 'white';
  const clock = readClock(game, toMove, now);
  if (!clock) return null;
  return clock.remainingMs <= -(LAG_CREDIT_CAP_MS + FLAG_CLAIM_MARGIN_MS) ? toMove : null;
}

/**
 * Whether a game that ended without a final move ended because `loser` ran
 * out of time, as opposed to resigning. The games table has no end-reason
 * column, so this reads the stored clock at `ended_at`: the move route flags
 * a mover with up to LAG_CREDIT_CAP_MS still on the raw clock (the lag
 * credit), and the claim route only once the clock is that far past zero.
 */
export function endedOnTime(row: GameClockState, loser: PieceColor): boolean {
  if (!row.ended_at || ((row.turn as PieceColor) || 'white') !== loser) return false;
  const clock = readClock(row, loser, Date.parse(row.ended_at));
  return clock != null && clock.remainingMs <= LAG_CREDIT_CAP_MS;
}

/**
 * Estimates the offset between this client's clock and the server's from
 * responses that carry the server's `timestamp`. Keeps the sample with the
 * shortest round trip, the one whose midpoint guess is most accurate.
 */
export class ServerClockOffset {
  private bestRttMs = Infinity;
  private offsetMs = 0;

  /** `sentAt` and `receivedAt` are this client's Date.now() around the request. */
  add(sentAt: number, receivedAt: number, serverTimestamp: number): void {
    const rtt = receivedAt - sentAt;
    if (!Number.isFinite(serverTimestamp) || rtt < 0 || rtt > this.bestRttMs) return;
    this.bestRttMs = rtt;
    this.offsetMs = serverTimestamp - (sentAt + rtt / 2);
  }

  /** Add this to Date.now() to estimate the server's time. */
  get value(): number {
    return this.offsetMs;
  }

  reset(): void {
    this.bestRttMs = Infinity;
    this.offsetMs = 0;
  }
}
