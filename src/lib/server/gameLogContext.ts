import type { ChessMove } from '@/types/game';

/** The `games` columns worth attaching to an error. All optional: callers pass whatever row they have. */
export interface GameLogRow {
  id: string;
  mode?: string | null;
  variant?: string | null;
  status?: string | null;
  turn?: string | null;
  fen?: string | null;
  moves?: Pick<ChessMove, 'from' | 'to' | 'promotion'>[] | null;
}

const PROMOTION_LETTER: Record<string, string> = { queen: 'q', rook: 'r', bishop: 'b', knight: 'n' };

/**
 * Log context that makes a game bug reproducible: id, status and the move
 * list as one UCI string ("e2e4 e7e5 …"), which can be pasted into
 * replayMoves() or turned into a PGN to load on /dev/board. Player ids are
 * left out on purpose — the game id is enough to look them up.
 */
export function gameLogContext(row: GameLogRow): Record<string, unknown> {
  const moves = row.moves ?? [];
  return {
    gameId: row.id,
    mode: row.mode ?? undefined,
    variant: row.variant ?? undefined,
    status: row.status ?? undefined,
    turn: row.turn ?? undefined,
    fen: row.fen ?? undefined,
    moveCount: moves.length,
    moves: moves
      .map((m) => `${m.from}${m.to}${m.promotion ? PROMOTION_LETTER[m.promotion] ?? '' : ''}`)
      .join(' '),
  };
}
