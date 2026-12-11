import type { PieceColor } from '@/types/game';

/** How a finished game went for one player. 'aborted': abandoned with no winner. */
export type GameOutcome = 'win' | 'loss' | 'draw' | 'aborted';

interface ResultRow {
  status: string;
  winner_id: string | null;
}

export function gameOutcomeFor(row: ResultRow, playerId: string): GameOutcome {
  if (row.winner_id) return row.winner_id === playerId ? 'win' : 'loss';
  return row.status === 'abandoned' ? 'aborted' : 'draw';
}

export interface PlayerSummary {
  id: string;
  username: string;
  display_name: string;
}

/** One row of a player's game history, from that player's point of view. */
export interface GameHistoryEntry {
  id: string;
  created_at: string;
  ended_at: string | null;
  mode: string;
  time_control: string | null;
  initial_time_sec: number | null;
  increment_sec: number | null;
  color: PieceColor;
  /** Null for bot games, or an opponent whose account is gone. */
  opponent: PlayerSummary | null;
  outcome: GameOutcome;
  rating_change: number | null;
  move_count: number;
}

/** "5+3" style label, or null for untimed games. */
export function timeControlLabel(initialSec: number | null, incrementSec: number | null): string | null {
  if (initialSec == null) return null;
  const minutes = initialSec / 60;
  const base = Number.isInteger(minutes) ? String(minutes) : `${initialSec}s`;
  return `${base}+${incrementSec ?? 0}`;
}
