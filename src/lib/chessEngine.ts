/**
 * Chess engine facade used by the UI, GameManager, API routes and puzzle tools.
 *
 * - Wraparound mode (the Chess Unboxed variant) is implemented by the pure
 *   rules core in ./wrapBoard, which owns the real position: board, turn,
 *   castling rights, en passant square and move counters. See
 *   docs/WRAP_RULES.md.
 * - Standard mode delegates to chess.js. It's used to check whether a puzzle
 *   actually depends on the wrap (src/lib/puzzleValidation.ts).
 */

import { Chess, Square as ChessJSSquare } from 'chess.js';
import type { PieceType, PieceColor, Square, ChessPiece, ChessMove, GamePosition } from '@/types/game';
import {
  STARTING_FEN,
  applyMove,
  generateLegalMoves,
  isCheckmate as wrapIsCheckmate,
  isFiftyMoveRule as wrapIsFiftyMoveRule,
  isInCheck,
  isInsufficientMaterial as wrapIsInsufficientMaterial,
  isStalemate as wrapIsStalemate,
  legalMovesFrom,
  parseFen,
  positionKey,
  squareIndex,
  squareName,
  toFen,
  wrapType,
  type WrapMove,
  type WrapPosition,
} from './wrapBoard';
import { moveToSan } from './wrapNotation';

const CHESSJS_TYPES: Record<string, PieceType> = {
  p: 'pawn', r: 'rook', n: 'knight', b: 'bishop', q: 'queen', k: 'king',
};
const PROMOTION_TO_CHESSJS: Partial<Record<PieceType, 'q' | 'r' | 'b' | 'n'>> = {
  queen: 'q', rook: 'r', bishop: 'b', knight: 'n',
};

export type DrawReason = 'stalemate' | 'threefold-repetition' | 'fifty-move-rule' | 'insufficient-material';

export class WraparoundChessEngine {
  private chess: Chess;
  private isWraparoundMode: boolean;
  private wrap: WrapPosition;
  /** positionKey() after every half-move, for threefold repetition. */
  private history: string[];

  /** Throws on an invalid FEN, like chess.js. */
  constructor(fen?: string, wraparoundMode: boolean = false) {
    this.isWraparoundMode = wraparoundMode;
    if (wraparoundMode) {
      this.wrap = parseFen(fen ?? STARTING_FEN);
      this.chess = new Chess();
    } else {
      this.chess = new Chess(fen);
      this.wrap = parseFen(this.chess.fen());
    }
    this.history = [positionKey(this.wrap)];
  }

  /** Switch rules. The current position carries over. */
  setWraparoundMode(enabled: boolean): void {
    if (enabled === this.isWraparoundMode) return;
    if (enabled) {
      this.wrap = parseFen(this.chess.fen());
    } else {
      this.chess.load(toFen(this.wrap));
    }
    this.isWraparoundMode = enabled;
    this.history = [positionKey(this.wrap)];
  }

  getWraparoundMode(): boolean {
    return this.isWraparoundMode;
  }

  getPiece(square: Square): ChessPiece | null {
    if (this.isWraparoundMode) {
      const sq = squareIndex(square);
      return sq >= 0 ? this.wrap.board[sq] : null;
    }
    const piece = squareIndex(square) >= 0 ? this.chess.get(square as ChessJSSquare) : undefined;
    return piece ? { type: CHESSJS_TYPES[piece.type], color: piece.color === 'w' ? 'white' : 'black' } : null;
  }

  /** Destination squares for the piece on `square` (either colour). */
  getLegalMoves(square: Square): Square[] {
    const sq = squareIndex(square);
    if (sq < 0) return [];
    if (this.isWraparoundMode) {
      return [...new Set(legalMovesFrom(this.wrap, sq).map((m) => squareName(m.to)))];
    }
    return this.chess.moves({ square: square as ChessJSSquare, verbose: true }).map((m) => m.to as Square);
  }

  isValidWraparoundMove(from: Square, to: Square): boolean {
    return this.getLegalMoves(from).includes(to);
  }

  /**
   * Plays a move for the side to move. Returns null if it's illegal.
   * A pawn reaching the last rank without a promotion piece becomes a queen.
   */
  makeMove(from: Square, to: Square, promotion?: PieceType): ChessMove | null {
    return this.isWraparoundMode ? this.makeWraparoundMove(from, to, promotion) : this.makeStandardMove(from, to, promotion);
  }

  private makeWraparoundMove(from: Square, to: Square, promotion?: PieceType): ChessMove | null {
    const fromSq = squareIndex(from);
    const toSq = squareIndex(to);
    if (fromSq < 0 || toSq < 0) return null;
    const piece = this.wrap.board[fromSq];
    if (!piece || piece.color !== this.wrap.turn) return null;

    const candidates = legalMovesFrom(this.wrap, fromSq).filter((m) => m.to === toSq);
    if (candidates.length === 0) return null;
    let move: WrapMove | undefined = candidates[0];
    if (move.promotion) {
      move = candidates.find((m) => m.promotion === (promotion ?? 'queen'));
      if (!move) return null; // e.g. promotion to a king or pawn
    }

    const san = moveToSan(this.wrap, move);
    this.wrap = applyMove(this.wrap, move);
    this.history.push(positionKey(this.wrap));

    return {
      san,
      from,
      to,
      piece: move.piece,
      captured: move.captured,
      promotion: move.promotion,
      castling: move.castling,
      enPassant: move.enPassant ?? false,
      isCheck: isInCheck(this.wrap),
      isCheckmate: wrapIsCheckmate(this.wrap),
      isStalemate: wrapIsStalemate(this.wrap),
      isWraparound: move.wrapped,
      wraparoundType: wrapType(move),
      wraparoundDistance: move.path.length - 1,
      wraparoundPath: move.path.map(squareName),
      timestamp: Date.now(),
    };
  }

  private makeStandardMove(from: Square, to: Square, promotion?: PieceType): ChessMove | null {
    try {
      const result = this.chess.move({
        from: from as ChessJSSquare,
        to: to as ChessJSSquare,
        promotion: promotion ? PROMOTION_TO_CHESSJS[promotion] : undefined,
      });
      this.wrap = parseFen(this.chess.fen());
      this.history.push(positionKey(this.wrap));
      return {
        from,
        to,
        piece: this.getPiece(to)!,
        captured: result.captured
          ? { type: CHESSJS_TYPES[result.captured], color: result.color === 'w' ? 'black' : 'white' }
          : undefined,
        promotion: result.promotion ? CHESSJS_TYPES[result.promotion] : undefined,
        castling: result.flags.includes('k') ? 'kingside' : result.flags.includes('q') ? 'queenside' : undefined,
        enPassant: result.flags.includes('e'),
        isCheck: this.chess.inCheck(),
        isCheckmate: this.chess.isCheckmate(),
        isStalemate: this.chess.isStalemate(),
        san: result.san,
        timestamp: Date.now(),
      };
    } catch {
      return null; // chess.js throws on illegal moves
    }
  }

  fen(): string {
    return this.isWraparoundMode ? toFen(this.wrap) : this.chess.fen();
  }

  turn(): PieceColor {
    return this.isWraparoundMode ? this.wrap.turn : this.chess.turn() === 'w' ? 'white' : 'black';
  }

  inCheck(): boolean {
    return this.isWraparoundMode ? isInCheck(this.wrap) : this.chess.inCheck();
  }

  isCheckmate(): boolean {
    return this.isWraparoundMode ? wrapIsCheckmate(this.wrap) : this.chess.isCheckmate();
  }

  isStalemate(): boolean {
    return this.isWraparoundMode ? wrapIsStalemate(this.wrap) : this.chess.isStalemate();
  }

  isThreefoldRepetition(): boolean {
    if (!this.isWraparoundMode) return this.chess.isThreefoldRepetition();
    const current = positionKey(this.wrap);
    return this.history.filter((key) => key === current).length >= 3;
  }

  isFiftyMoveRule(): boolean {
    return this.isWraparoundMode ? wrapIsFiftyMoveRule(this.wrap) : this.chess.isDrawByFiftyMoves();
  }

  isInsufficientMaterial(): boolean {
    return this.isWraparoundMode ? wrapIsInsufficientMaterial(this.wrap.board) : this.chess.isInsufficientMaterial();
  }

  /** Why the position is drawn, or null if it isn't. */
  getDrawReason(): DrawReason | null {
    if (this.isStalemate()) return 'stalemate';
    if (this.isInsufficientMaterial()) return 'insufficient-material';
    if (this.isFiftyMoveRule()) return 'fifty-move-rule';
    if (this.isThreefoldRepetition()) return 'threefold-repetition';
    return null;
  }

  isDraw(): boolean {
    return this.getDrawReason() !== null;
  }

  isGameOver(): boolean {
    return this.isCheckmate() || this.isDraw();
  }

  /** All legal moves for the side to move, as from/to pairs. */
  allLegalMoves(): { from: Square; to: Square; promotion?: PieceType }[] {
    if (this.isWraparoundMode) {
      return generateLegalMoves(this.wrap).map((m) => ({
        from: squareName(m.from),
        to: squareName(m.to),
        promotion: m.promotion,
      }));
    }
    return this.chess.moves({ verbose: true }).map((m) => ({
      from: m.from as Square,
      to: m.to as Square,
      promotion: m.promotion ? CHESSJS_TYPES[m.promotion] : undefined,
    }));
  }

  reset(): void {
    this.load(STARTING_FEN);
  }

  /** Loads a FEN. Returns false (and keeps the current position) if it's invalid. */
  load(fen: string): boolean {
    try {
      if (this.isWraparoundMode) {
        this.wrap = parseFen(fen);
      } else {
        this.chess.load(fen);
        this.wrap = parseFen(this.chess.fen());
      }
      this.history = [positionKey(this.wrap)];
      return true;
    } catch {
      return false;
    }
  }

  /** Every square mapped to its piece (or null). */
  getPosition(): Record<Square, ChessPiece | null> {
    const position: Record<Square, ChessPiece | null> = {};
    for (let sq = 0; sq < 64; sq++) position[squareName(sq)] = this.wrap.board[sq];
    return position;
  }

  /** Full position details in the shape GameManager stores. */
  getGamePosition(): GamePosition {
    const pos = this.isWraparoundMode ? this.wrap : parseFen(this.chess.fen());
    return {
      board: this.getPosition(),
      turn: pos.turn,
      castling: { ...pos.castling },
      enPassantTarget: pos.epSquare === null ? undefined : squareName(pos.epSquare),
      halfmoveClock: pos.halfmove,
      fullmoveNumber: pos.fullmove,
    };
  }

  /** Underlying chess.js instance. Only meaningful in standard mode. */
  getChessJS(): Chess {
    return this.chess;
  }
}
