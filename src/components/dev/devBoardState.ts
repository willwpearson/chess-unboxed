/**
 * State for the dev position loader (/dev/board): a start position plus the
 * moves played from it, kept as a stack so undo is a pop. Pure — every
 * function returns a new state — and built straight on the wrapBoard rules
 * core. Nothing here talks to the server.
 */

import type { ChessMove, PieceType, Square } from '@/types/game';
import {
  FenError,
  STARTING_FEN,
  applyMove,
  isCheckmate,
  isFiftyMoveRule,
  isInCheck,
  isInsufficientMaterial,
  isStalemate,
  legalMovesFrom,
  parseFen,
  positionKey,
  squareIndex,
  squareName,
  toFen,
  type WrapMove,
  type WrapPosition,
} from '@/lib/wrapBoard';
import { moveToSan, parsePgn } from '@/lib/wrapNotation';

/** FENs are short; anything longer than this is rejected before parsing. */
export const MAX_FEN_LENGTH = 120;

export interface DevBoardState {
  startFen: string;
  /** Position before each move, then the current one (length = moves + 1). */
  positions: WrapPosition[];
  moves: WrapMove[];
  sans: string[];
}

export type DevBoardStatus =
  | { kind: 'playing'; inCheck: boolean }
  | { kind: 'checkmate'; winner: 'white' | 'black' }
  | { kind: 'draw'; reason: 'stalemate' | 'insufficient-material' | 'fifty-move-rule' | 'threefold-repetition' };

/** Parses `fen` into a fresh state. Throws FenError with a readable message. */
export function stateFromFen(fen: string): DevBoardState {
  const trimmed = fen.trim();
  if (trimmed.length > MAX_FEN_LENGTH) throw new FenError('FEN is too long');
  const pos = parseFen(trimmed);
  return { startFen: toFen(pos), positions: [pos], moves: [], sans: [] };
}

export const initialState = (): DevBoardState => stateFromFen(STARTING_FEN);

/** Loads a PGN (wrap rules). Throws NotationError with the failing ply. */
export function stateFromPgn(pgn: string): DevBoardState {
  const game = parsePgn(pgn);
  return {
    startFen: toFen(game.positions[0]),
    positions: game.positions,
    moves: game.moves,
    sans: game.sans,
  };
}

export const currentPosition = (state: DevBoardState): WrapPosition =>
  state.positions[state.positions.length - 1];

export const currentFen = (state: DevBoardState): string => toFen(currentPosition(state));

/**
 * Legal destination squares for the piece on `square` (side to move only).
 * Rule-based draws (insufficient material, 50-move, threefold) are reported
 * by status() but don't stop play: this is a QA tool, and e.g. K+N v K is
 * exactly where knight wraps get tested.
 */
export function legalTargets(state: DevBoardState, square: Square): Square[] {
  const pos = currentPosition(state);
  const sq = squareIndex(square);
  if (sq < 0 || pos.board[sq]?.color !== pos.turn) return [];
  return [...new Set(legalMovesFrom(pos, sq).map((m) => squareName(m.to)))];
}

/**
 * Plays from→to for the side to move. Returns the same state object if the
 * move is illegal. Promotion defaults to a queen.
 */
export function playMove(state: DevBoardState, from: Square, to: Square, promotion?: PieceType): DevBoardState {
  const pos = currentPosition(state);
  const fromSq = squareIndex(from);
  const toSq = squareIndex(to);
  if (fromSq < 0 || toSq < 0 || pos.board[fromSq]?.color !== pos.turn) return state;

  const candidates = legalMovesFrom(pos, fromSq).filter((m) => m.to === toSq);
  const move = candidates[0]?.promotion
    ? candidates.find((m) => m.promotion === (promotion ?? 'queen'))
    : candidates[0];
  if (!move) return state;

  return {
    ...state,
    positions: [...state.positions, applyMove(pos, move)],
    moves: [...state.moves, move],
    sans: [...state.sans, moveToSan(pos, move)],
  };
}

export function undo(state: DevBoardState): DevBoardState {
  if (state.moves.length === 0) return state;
  return {
    ...state,
    positions: state.positions.slice(0, -1),
    moves: state.moves.slice(0, -1),
    sans: state.sans.slice(0, -1),
  };
}

export function reset(state: DevBoardState): DevBoardState {
  return { ...state, positions: state.positions.slice(0, 1), moves: [], sans: [] };
}

export function status(state: DevBoardState): DevBoardStatus {
  const pos = currentPosition(state);
  if (isCheckmate(pos)) return { kind: 'checkmate', winner: pos.turn === 'white' ? 'black' : 'white' };
  if (isStalemate(pos)) return { kind: 'draw', reason: 'stalemate' };
  if (isInsufficientMaterial(pos.board)) return { kind: 'draw', reason: 'insufficient-material' };
  if (isFiftyMoveRule(pos)) return { kind: 'draw', reason: 'fifty-move-rule' };
  const key = positionKey(pos);
  if (state.positions.filter((p) => positionKey(p) === key).length >= 3) {
    return { kind: 'draw', reason: 'threefold-repetition' };
  }
  return { kind: 'playing', inCheck: isInCheck(pos) };
}

/** The moves in the shape MoveHistory renders. */
export function historyMoves(state: DevBoardState): ChessMove[] {
  return state.moves.map((m) => ({
    from: squareName(m.from),
    to: squareName(m.to),
    piece: m.piece,
    captured: m.captured,
    promotion: m.promotion,
    castling: m.castling,
    enPassant: m.enPassant ?? false,
    isWraparound: m.wrapped,
    wraparoundPath: m.path.map(squareName),
    timestamp: 0,
  }));
}

/** Relative link that preloads `fen` on the dev board. */
export const shareLink = (fen: string): string => `/dev/board?fen=${encodeURIComponent(fen)}`;
