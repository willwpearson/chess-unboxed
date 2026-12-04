import type { PieceColor } from '@/types/game';

/** How a finished rated game moved one player's rating. */
export interface RatingResult {
  delta: number;
  /** Rating bucket the change applied to ('bullet' | 'blitz' | 'rapid' | 'classical'), if known. */
  timeControl: string | null;
}

interface GameRatingRow {
  time_control?: string | null;
  rating_change_white?: number | null;
  rating_change_black?: number | null;
}

/**
 * Reads one player's rating change from a `games` row. Null until the server
 * has written it: applyRankedResult runs after the game is marked completed,
 * so the first completed row a client sees usually has no deltas yet. Also
 * null for unrated games.
 */
export function ratingResultFromRow(row: GameRatingRow, color: PieceColor | null): RatingResult | null {
  if (!color) return null;
  const delta = color === 'white' ? row.rating_change_white : row.rating_change_black;
  if (typeof delta !== 'number') return null;
  return { delta, timeControl: row.time_control ?? null };
}
