import { replayMoves } from '@/lib/wrapNotation';
import { squareName, type Board } from '@/lib/wrapBoard';
import type { ChessMove, ChessPiece, PieceColor, Square } from '@/types/game';

export type BoardRecord = Record<Square, ChessPiece | null>;

export interface GameReplay {
  /** Board after each ply; boards[0] is the start (length = moves + 1). */
  boards: BoardRecord[];
  /** Side to move in each of those positions. */
  turns: PieceColor[];
  sans: string[];
}

export function boardToRecord(board: Board): BoardRecord {
  const record: BoardRecord = {};
  for (let sq = 0; sq < 64; sq++) record[squareName(sq)] = board[sq];
  return record;
}

/**
 * Every position of a stored game, for stepping through it. Throws
 * NotationError if a stored move doesn't replay under the current rules.
 */
export function buildGameReplay(moves: readonly ChessMove[]): GameReplay {
  const replay = replayMoves(moves);
  return {
    boards: replay.positions.map((p) => boardToRecord(p.board)),
    turns: replay.positions.map((p) => p.turn),
    sans: replay.sans,
  };
}
