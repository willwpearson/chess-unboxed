/**
 * Pure rules core for the Chess Unboxed (left/right wraparound) variant.
 *
 * Implements docs/WRAP_RULES.md. No chess.js, no logging, no mutation of
 * inputs: every function takes a WrapPosition and returns new data, which
 * keeps it safe to share between the client, API routes, the bot and the
 * puzzle tooling.
 *
 * Board layout: a flat 64-entry array, index = rank * 8 + file, with rank 0
 * being rank "1" and file 0 being file "a". File arithmetic is modulo 8;
 * rank arithmetic is bounded.
 */

import type { ChessPiece, PieceColor, PieceType, Square } from '@/types/game';

export const STARTING_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export type Board = (ChessPiece | null)[];
export type PromotionType = 'queen' | 'rook' | 'bishop' | 'knight';
export type WrapType = 'horizontal' | 'vertical' | 'diagonal' | 'knight';

export interface CastlingRights {
  whiteKingside: boolean;
  whiteQueenside: boolean;
  blackKingside: boolean;
  blackQueenside: boolean;
}

export interface WrapPosition {
  board: Board;
  turn: PieceColor;
  castling: CastlingRights;
  /** Square a pawn may capture onto en passant, or null. */
  epSquare: number | null;
  halfmove: number;
  fullmove: number;
}

export interface WrapMove {
  from: number;
  to: number;
  piece: ChessPiece;
  captured?: ChessPiece;
  promotion?: PromotionType;
  castling?: 'kingside' | 'queenside';
  enPassant?: boolean;
  /** Squares visited, including from and to. Knights record [from, to]. */
  path: number[];
  /** True when the path crosses the a/h seam. */
  wrapped: boolean;
}

export class FenError extends Error {}

// ---------------------------------------------------------------------------
// Coordinates
// ---------------------------------------------------------------------------

export const fileOf = (sq: number): number => sq & 7;
export const rankOf = (sq: number): number => sq >> 3;
const wrapFile = (file: number): number => ((file % 8) + 8) % 8;
const index = (file: number, rank: number): number => rank * 8 + file;

export function squareName(sq: number): Square {
  return `${String.fromCharCode(97 + fileOf(sq))}${rankOf(sq) + 1}`;
}

/** Returns the board index for "e4"-style names, or -1 if invalid. */
export function squareIndex(name: string): number {
  if (typeof name !== 'string' || !/^[a-h][1-8]$/.test(name)) return -1;
  return index(name.charCodeAt(0) - 97, name.charCodeAt(1) - 49);
}

const opposite = (color: PieceColor): PieceColor => (color === 'white' ? 'black' : 'white');

// ---------------------------------------------------------------------------
// FEN
// ---------------------------------------------------------------------------

const FEN_TO_TYPE: Record<string, PieceType> = {
  p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king',
};
const TYPE_TO_FEN: Record<PieceType, string> = {
  pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k',
};

const A1 = 0, E1 = 4, H1 = 7, A8 = 56, E8 = 60, H8 = 63;

export function parseFen(fen: string): WrapPosition {
  if (typeof fen !== 'string') throw new FenError('FEN must be a string');
  const fields = fen.trim().split(/\s+/);
  if (fields.length < 4 || fields.length > 6) throw new FenError('FEN must have 4 to 6 fields');
  const [placement, turnField, castlingField, epField, halfField = '0', fullField = '1'] = fields;

  const rows = placement.split('/');
  if (rows.length !== 8) throw new FenError('FEN placement must have 8 ranks');
  const board: Board = new Array(64).fill(null);
  const kings = { white: 0, black: 0 };

  rows.forEach((row, rowIdx) => {
    const rank = 7 - rowIdx;
    let file = 0;
    for (const ch of row) {
      if (/[1-8]/.test(ch)) {
        file += Number(ch);
      } else {
        const type = FEN_TO_TYPE[ch.toLowerCase()];
        if (!type) throw new FenError(`Invalid piece "${ch}" in FEN`);
        if (file > 7) throw new FenError('FEN rank overflows 8 files');
        const color: PieceColor = ch === ch.toUpperCase() ? 'white' : 'black';
        if (type === 'pawn' && (rank === 0 || rank === 7)) throw new FenError('Pawn on back rank');
        if (type === 'king') kings[color]++;
        board[index(file, rank)] = { type, color };
        file++;
      }
    }
    if (file !== 8) throw new FenError('FEN rank must cover exactly 8 files');
  });
  if (kings.white !== 1 || kings.black !== 1) throw new FenError('Each side needs exactly one king');

  if (turnField !== 'w' && turnField !== 'b') throw new FenError('Invalid side to move');
  const turn: PieceColor = turnField === 'w' ? 'white' : 'black';

  if (!/^(-|K?Q?k?q?)$/.test(castlingField) || castlingField === '') throw new FenError('Invalid castling field');
  const is = (sq: number, type: PieceType, color: PieceColor) =>
    board[sq]?.type === type && board[sq]?.color === color;
  // Rights that the pieces can't back up are dropped rather than trusted.
  const castling: CastlingRights = {
    whiteKingside: castlingField.includes('K') && is(E1, 'king', 'white') && is(H1, 'rook', 'white'),
    whiteQueenside: castlingField.includes('Q') && is(E1, 'king', 'white') && is(A1, 'rook', 'white'),
    blackKingside: castlingField.includes('k') && is(E8, 'king', 'black') && is(H8, 'rook', 'black'),
    blackQueenside: castlingField.includes('q') && is(E8, 'king', 'black') && is(A8, 'rook', 'black'),
  };

  let epSquare: number | null = null;
  if (epField !== '-') {
    const sq = squareIndex(epField);
    const expectedRank = turn === 'white' ? 5 : 2;
    if (sq < 0 || rankOf(sq) !== expectedRank) throw new FenError('Invalid en passant square');
    epSquare = sq;
  }

  if (!/^\d+$/.test(halfField) || !/^\d+$/.test(fullField)) throw new FenError('Invalid move counters');
  const fullmove = Number(fullField);
  if (fullmove < 1) throw new FenError('Fullmove number must be at least 1');

  return { board, turn, castling, epSquare, halfmove: Number(halfField), fullmove };
}

function placementFen(board: Board): string {
  const rows: string[] = [];
  for (let rank = 7; rank >= 0; rank--) {
    let row = '';
    let empty = 0;
    for (let file = 0; file < 8; file++) {
      const piece = board[index(file, rank)];
      if (!piece) {
        empty++;
        continue;
      }
      if (empty) row += empty;
      empty = 0;
      const ch = TYPE_TO_FEN[piece.type];
      row += piece.color === 'white' ? ch.toUpperCase() : ch;
    }
    if (empty) row += empty;
    rows.push(row);
  }
  return rows.join('/');
}

function castlingFen(c: CastlingRights): string {
  const s = `${c.whiteKingside ? 'K' : ''}${c.whiteQueenside ? 'Q' : ''}${c.blackKingside ? 'k' : ''}${c.blackQueenside ? 'q' : ''}`;
  return s || '-';
}

/** FEN fields 1-4: what threefold repetition compares. */
export function positionKey(pos: WrapPosition): string {
  return [
    placementFen(pos.board),
    pos.turn === 'white' ? 'w' : 'b',
    castlingFen(pos.castling),
    pos.epSquare === null ? '-' : squareName(pos.epSquare),
  ].join(' ');
}

export function toFen(pos: WrapPosition): string {
  return `${positionKey(pos)} ${pos.halfmove} ${pos.fullmove}`;
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

type Dir = readonly [number, number]; // [fileStep, rankStep]

// Rightward rays first so that, when one target is reachable two ways with
// equal path length, the rightward path is the one recorded (spec §2).
const ROOK_DIRS: readonly Dir[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const BISHOP_DIRS: readonly Dir[] = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const KING_DIRS: readonly Dir[] = [...ROOK_DIRS, ...BISHOP_DIRS];
const KNIGHT_JUMPS: readonly Dir[] = [
  [1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2],
];

/** One-step target (king/knight/pawn), or null if it leaves the board vertically. */
function step(from: number, df: number, dr: number): { sq: number; wrapped: boolean } | null {
  const rawFile = fileOf(from) + df;
  const rank = rankOf(from) + dr;
  if (rank < 0 || rank > 7) return null;
  return { sq: index(wrapFile(rawFile), rank), wrapped: rawFile < 0 || rawFile > 7 };
}

interface RayHit {
  to: number;
  path: number[];
  wrapped: boolean;
}

/**
 * Walks a sliding ray, yielding every square up to and including the first
 * occupied one. Stops at ranks 1/8 and before returning to the origin (the
 * looping slider rule).
 */
function walkRay(board: Board, from: number, [df, dr]: Dir, visit: (hit: RayHit) => void): void {
  const path = [from];
  let wrapped = false;
  let current = from;
  for (let i = 0; i < 7; i++) {
    const next = step(current, df, dr);
    if (!next || next.sq === from) return;
    wrapped ||= next.wrapped;
    current = next.sq;
    path.push(current);
    visit({ to: current, path: [...path], wrapped });
    if (board[current]) return;
  }
}

// ---------------------------------------------------------------------------
// Attacks
// ---------------------------------------------------------------------------

/** Is `sq` attacked by any piece of colour `by`? Uses wrapped geometry. */
export function isSquareAttacked(board: Board, sq: number, by: PieceColor): boolean {
  const isBy = (s: number, ...types: PieceType[]) => {
    const p = board[s];
    return !!p && p.color === by && types.includes(p.type);
  };

  for (const [df, dr] of KNIGHT_JUMPS) {
    const t = step(sq, df, dr);
    if (t && isBy(t.sq, 'knight')) return true;
  }
  for (const [df, dr] of KING_DIRS) {
    const t = step(sq, df, dr);
    if (t && isBy(t.sq, 'king')) return true;
  }
  // A pawn of colour `by` attacks diagonally forward, so look one rank back.
  const pawnRank = by === 'white' ? -1 : 1;
  for (const df of [-1, 1]) {
    const t = step(sq, df, pawnRank);
    if (t && isBy(t.sq, 'pawn')) return true;
  }

  const firstPieceOnRay = (dir: Dir): number => {
    let hit = -1;
    walkRay(board, sq, dir, ({ to }) => {
      if (board[to]) hit = to;
    });
    return hit;
  };
  for (const dir of ROOK_DIRS) {
    const hit = firstPieceOnRay(dir);
    if (hit >= 0 && isBy(hit, 'rook', 'queen')) return true;
  }
  for (const dir of BISHOP_DIRS) {
    const hit = firstPieceOnRay(dir);
    if (hit >= 0 && isBy(hit, 'bishop', 'queen')) return true;
  }
  return false;
}

export function findKing(board: Board, color: PieceColor): number {
  return board.findIndex((p) => p?.type === 'king' && p.color === color);
}

export function isInCheck(pos: WrapPosition, color: PieceColor = pos.turn): boolean {
  const king = findKing(pos.board, color);
  return king >= 0 && isSquareAttacked(pos.board, king, opposite(color));
}

// ---------------------------------------------------------------------------
// Move generation
// ---------------------------------------------------------------------------

const PROMOTIONS: readonly PromotionType[] = ['queen', 'rook', 'bishop', 'knight'];

function pseudoMovesFrom(pos: WrapPosition, from: number): WrapMove[] {
  const { board } = pos;
  const piece = board[from];
  if (!piece) return [];
  const moves: WrapMove[] = [];
  const enemy = (sq: number) => !!board[sq] && board[sq]!.color !== piece.color;

  const add = (to: number, path: number[], wrapped: boolean, extra: Partial<WrapMove> = {}) => {
    moves.push({ from, to, piece, captured: board[to] ?? undefined, path, wrapped, ...extra });
  };

  const slide = (dirs: readonly Dir[]) => {
    // Union of rays; a target reachable two ways is one move with the
    // shorter path (ties keep the earlier, rightward ray).
    const byTarget = new Map<number, RayHit>();
    for (const dir of dirs) {
      walkRay(board, from, dir, (hit) => {
        if (board[hit.to] && !enemy(hit.to)) return;
        const existing = byTarget.get(hit.to);
        if (!existing || hit.path.length < existing.path.length) byTarget.set(hit.to, hit);
      });
    }
    for (const hit of byTarget.values()) add(hit.to, hit.path, hit.wrapped);
  };

  const jump = (offsets: readonly Dir[]) => {
    for (const [df, dr] of offsets) {
      const t = step(from, df, dr);
      if (!t || (board[t.sq] && !enemy(t.sq))) continue;
      add(t.sq, [from, t.sq], t.wrapped);
    }
  };

  switch (piece.type) {
    case 'rook':
      slide(ROOK_DIRS);
      break;
    case 'bishop':
      slide(BISHOP_DIRS);
      break;
    case 'queen':
      slide(KING_DIRS);
      break;
    case 'knight':
      jump(KNIGHT_JUMPS);
      break;
    case 'king':
      jump(KING_DIRS);
      addCastling(pos, from, piece.color, moves);
      break;
    case 'pawn':
      addPawnMoves(pos, from, piece, moves);
      break;
  }
  return moves;
}

function addPawnMoves(pos: WrapPosition, from: number, piece: ChessPiece, moves: WrapMove[]): void {
  const { board } = pos;
  const dir = piece.color === 'white' ? 1 : -1;
  const lastRank = piece.color === 'white' ? 7 : 0;
  const startRank = piece.color === 'white' ? 1 : 6;

  const push = (to: number, wrapped: boolean, extra: Partial<WrapMove> = {}) => {
    const base: WrapMove = {
      from, to, piece, captured: board[to] ?? undefined, path: [from, to], wrapped, ...extra,
    };
    if (rankOf(to) === lastRank) {
      for (const promotion of PROMOTIONS) moves.push({ ...base, promotion });
    } else {
      moves.push(base);
    }
  };

  const one = step(from, 0, dir);
  if (one && !board[one.sq]) {
    push(one.sq, false);
    const two = step(one.sq, 0, dir);
    if (rankOf(from) === startRank && two && !board[two.sq]) {
      moves.push({ from, to: two.sq, piece, path: [from, one.sq, two.sq], wrapped: false });
    }
  }

  for (const df of [-1, 1]) {
    const t = step(from, df, dir);
    if (!t) continue;
    const target = board[t.sq];
    if (target && target.color !== piece.color) {
      push(t.sq, t.wrapped);
    } else if (!target && t.sq === pos.epSquare && piece.color === pos.turn) {
      const capturedSq = index(fileOf(t.sq), rankOf(from));
      moves.push({
        from, to: t.sq, piece, captured: board[capturedSq] ?? undefined,
        enPassant: true, path: [from, t.sq], wrapped: t.wrapped,
      });
    }
  }
}

function addCastling(pos: WrapPosition, from: number, color: PieceColor, moves: WrapMove[]): void {
  const { board, castling } = pos;
  const home = color === 'white' ? E1 : E8;
  if (from !== home) return;
  const enemy = opposite(color);
  const base = home - 4; // a1 / a8
  const empty = (...files: number[]) => files.every((f) => !board[base + f]);
  const safe = (...files: number[]) => files.every((f) => !isSquareAttacked(board, base + f, enemy));
  const king = board[from]!;
  const ownRook = (file: number) => board[base + file]?.type === 'rook' && board[base + file]?.color === color;

  const kingside = color === 'white' ? castling.whiteKingside : castling.blackKingside;
  if (kingside && ownRook(7) && empty(5, 6) && safe(4, 5, 6)) {
    moves.push({ from, to: base + 6, piece: king, castling: 'kingside', path: [from, base + 5, base + 6], wrapped: false });
  }
  const queenside = color === 'white' ? castling.whiteQueenside : castling.blackQueenside;
  if (queenside && ownRook(0) && empty(1, 2, 3) && safe(4, 3, 2)) {
    moves.push({ from, to: base + 2, piece: king, castling: 'queenside', path: [from, base + 3, base + 2], wrapped: false });
  }
}

/** Legal moves for the piece on `from` (either colour; en passant only for the side to move). */
export function legalMovesFrom(pos: WrapPosition, from: number): WrapMove[] {
  const piece = pos.board[from];
  if (!piece) return [];
  return pseudoMovesFrom(pos, from).filter((move) => {
    return !isInCheck(applyMove(pos, move), piece.color);
  });
}

/** All legal moves for the side to move. */
export function generateLegalMoves(pos: WrapPosition): WrapMove[] {
  const moves: WrapMove[] = [];
  for (let sq = 0; sq < 64; sq++) {
    if (pos.board[sq]?.color === pos.turn) moves.push(...legalMovesFrom(pos, sq));
  }
  return moves;
}

export function hasLegalMoves(pos: WrapPosition): boolean {
  for (let sq = 0; sq < 64; sq++) {
    if (pos.board[sq]?.color === pos.turn && legalMovesFrom(pos, sq).length > 0) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Applying moves
// ---------------------------------------------------------------------------

/**
 * Returns the position after `move`. Does not check legality — callers
 * should only pass moves from legalMovesFrom/generateLegalMoves.
 */
export function applyMove(pos: WrapPosition, move: WrapMove): WrapPosition {
  const board = pos.board.slice();
  const { from, to, piece } = move;
  const color = piece.color;

  board[from] = null;
  board[to] = move.promotion ? { type: move.promotion, color } : piece;

  if (move.enPassant) board[index(fileOf(to), rankOf(from))] = null;
  if (move.castling) {
    const base = color === 'white' ? A1 : A8;
    const [rookFrom, rookTo] = move.castling === 'kingside' ? [base + 7, base + 5] : [base, base + 3];
    board[rookTo] = board[rookFrom];
    board[rookFrom] = null;
  }

  const castling = { ...pos.castling };
  if (piece.type === 'king') {
    if (color === 'white') castling.whiteKingside = castling.whiteQueenside = false;
    else castling.blackKingside = castling.blackQueenside = false;
  }
  for (const sq of [from, to]) {
    if (sq === A1) castling.whiteQueenside = false;
    if (sq === H1) castling.whiteKingside = false;
    if (sq === A8) castling.blackQueenside = false;
    if (sq === H8) castling.blackKingside = false;
  }

  // Only record an en passant square when a capture is actually on offer
  // (an enemy pawn beside the landing square, adjacency wrapping).
  let epSquare: number | null = null;
  if (piece.type === 'pawn' && Math.abs(rankOf(to) - rankOf(from)) === 2) {
    const enemyPawnBeside = [-1, 1].some((df) => {
      const p = board[index(wrapFile(fileOf(to) + df), rankOf(to))];
      return p?.type === 'pawn' && p.color !== color;
    });
    if (enemyPawnBeside) epSquare = index(fileOf(from), (rankOf(from) + rankOf(to)) / 2);
  }

  return {
    board,
    turn: opposite(color),
    castling,
    epSquare,
    halfmove: piece.type === 'pawn' || move.captured ? 0 : pos.halfmove + 1,
    fullmove: color === 'black' ? pos.fullmove + 1 : pos.fullmove,
  };
}

// ---------------------------------------------------------------------------
// Game status
// ---------------------------------------------------------------------------

export function isCheckmate(pos: WrapPosition): boolean {
  return isInCheck(pos) && !hasLegalMoves(pos);
}

export function isStalemate(pos: WrapPosition): boolean {
  return !isInCheck(pos) && !hasLegalMoves(pos);
}

export function isFiftyMoveRule(pos: WrapPosition): boolean {
  return pos.halfmove >= 100;
}

/** Dead positions per spec §5 (K v K, K+minor v K, same-coloured bishops only). */
export function isInsufficientMaterial(board: Board): boolean {
  const others: { piece: ChessPiece; sq: number }[] = [];
  board.forEach((piece, sq) => {
    if (piece && piece.type !== 'king') others.push({ piece, sq });
  });
  if (others.length === 0) return true;
  if (others.length === 1 && ['bishop', 'knight'].includes(others[0].piece.type)) return true;
  if (others.every(({ piece }) => piece.type === 'bishop')) {
    const colours = new Set(others.map(({ sq }) => (fileOf(sq) + rankOf(sq)) % 2));
    return colours.size === 1;
  }
  return false;
}

/** Wrap classification used for UI/notation. */
export function wrapType(move: WrapMove): WrapType {
  if (move.piece.type === 'knight') return 'knight';
  const df = fileOf(move.to) !== fileOf(move.from);
  const dr = rankOf(move.to) !== rankOf(move.from);
  if (df && dr) return 'diagonal';
  return dr ? 'vertical' : 'horizontal';
}

/** Number of perft leaf nodes at `depth` — the standard move-generator check. */
export function perft(pos: WrapPosition, depth: number): number {
  if (depth === 0) return 1;
  const moves = generateLegalMoves(pos);
  if (depth === 1) return moves.length;
  let nodes = 0;
  for (const move of moves) nodes += perft(applyMove(pos, move), depth - 1);
  return nodes;
}
