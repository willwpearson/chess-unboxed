import { describe, expect, it } from 'vitest';
import {
  STARTING_FEN,
  FenError,
  applyMove,
  generateLegalMoves,
  isCheckmate,
  isFiftyMoveRule,
  isInCheck,
  isInsufficientMaterial,
  isSquareAttacked,
  isStalemate,
  legalMovesFrom,
  parseFen,
  perft,
  positionKey,
  squareIndex,
  squareName,
  toFen,
  wrapType,
  type WrapPosition,
} from './wrapBoard';

// Every count in this file was worked out by hand from docs/WRAP_RULES.md;
// the comment next to each assertion lists the squares.

const sq = (name: string) => squareIndex(name);
const targets = (pos: WrapPosition, from: string) =>
  [...new Set(legalMovesFrom(pos, sq(from)).map((m) => squareName(m.to)))].sort();
const play = (pos: WrapPosition, from: string, to: string, promotion?: string) => {
  const move = legalMovesFrom(pos, sq(from)).find(
    (m) => squareName(m.to) === to && (m.promotion ?? undefined) === promotion
  );
  if (!move) throw new Error(`illegal test move ${from}-${to}`);
  return applyMove(pos, move);
};

describe('squares', () => {
  it('round-trips names and rejects junk', () => {
    expect(squareName(sq('a1'))).toBe('a1');
    expect(squareName(sq('h8'))).toBe('h8');
    expect(squareIndex('i1')).toBe(-1);
    expect(squareIndex('a9')).toBe(-1);
    expect(squareIndex('e44')).toBe(-1);
  });
});

describe('FEN', () => {
  it('round-trips the starting position and arbitrary positions', () => {
    for (const fen of [
      STARTING_FEN,
      'r3k2r/8/8/8/8/b7/8/R3K2R w KQkq - 0 1',
      '4k3/8/8/p6P/8/8/8/4K3 w - a6 0 2',
      '8/8/8/8/8/5q2/8/K6k b - - 37 80',
    ]) {
      expect(toFen(parseFen(fen))).toBe(fen);
    }
  });

  it('defaults missing move counters', () => {
    expect(toFen(parseFen('4k3/8/8/8/8/8/8/4K3 w - -'))).toBe('4k3/8/8/8/8/8/8/4K3 w - - 0 1');
  });

  it.each([
    ['not-a-fen'],
    ['4k3/8/8/8/8/8/8/4K3 x - - 0 1'], // side to move
    ['4k3/8/8/8/8/8/8/4K4 w - - 0 1'], // 9 files
    ['4k3/8/8/8/8/8/8 w - - 0 1'], // 7 ranks
    ['8/8/8/8/8/8/8/4K3 w - - 0 1'], // missing black king
    ['4k3/8/8/8/8/8/8/3KK3 w - - 0 1'], // two white kings
    ['P3k3/8/8/8/8/8/8/4K3 w - - 0 1'], // pawn on back rank
    ['4k3/8/8/8/8/8/8/4K3 w KK - 0 1'], // castling field
    ['4k3/8/8/8/8/8/8/4K3 w - e3 0 1'], // ep square on wrong rank for side
    ['4k3/8/8/8/8/8/8/4K3 w - - -1 1'], // counters
    ['4k3/8/8/8/8/8/8/4X3 w - - 0 1'], // piece letter
  ])('rejects %s', (fen) => {
    expect(() => parseFen(fen)).toThrow(FenError);
  });

  it('drops castling rights the pieces cannot back up', () => {
    const pos = parseFen('4k3/8/8/8/8/8/8/4K3 w KQkq - 0 1');
    expect(toFen(pos)).toBe('4k3/8/8/8/8/8/8/4K3 w - - 0 1');
  });

  it('positionKey ignores the move counters', () => {
    expect(positionKey(parseFen('4k3/8/8/8/8/8/8/4K3 w - - 12 40'))).toBe('4k3/8/8/8/8/8/8/4K3 w - -');
  });
});

describe('piece movement on the cylinder', () => {
  it('rook on an empty rank reaches all 7 squares and never its own (looping slider rule)', () => {
    const pos = parseFen('7k/8/8/8/3R4/8/8/7K w - - 0 1');
    // rank: a4 b4 c4 e4 f4 g4 h4; file: d1 d2 d3 d5 d6 d7 d8
    expect(targets(pos, 'd4')).toEqual(
      ['a4', 'b4', 'c4', 'e4', 'f4', 'g4', 'h4', 'd1', 'd2', 'd3', 'd5', 'd6', 'd7', 'd8'].sort()
    );
  });

  it('rook goes the long way round when the short way is blocked', () => {
    // Black pawn on c4. Rightward ray: e4 f4 g4 h4 a4 b4 then c4 (capture).
    const pos = parseFen('7k/8/8/8/2pR4/8/8/7K w - - 0 1');
    const rank = targets(pos, 'd4').filter((s) => s[1] === '4');
    expect(rank).toEqual(['a4', 'b4', 'c4', 'e4', 'f4', 'g4', 'h4']);
    const b4 = legalMovesFrom(pos, sq('d4')).find((m) => squareName(m.to) === 'b4')!;
    expect(b4.wrapped).toBe(true);
    expect(b4.path.map(squareName)).toEqual(['d4', 'e4', 'f4', 'g4', 'h4', 'a4', 'b4']);
  });

  it('records the shorter clear path when a target is reachable both ways', () => {
    const pos = parseFen('7k/8/8/8/1R6/8/8/7K w - - 0 1');
    const g4 = legalMovesFrom(pos, sq('b4')).find((m) => squareName(m.to) === 'g4')!;
    // b4->a4->h4->g4 (3 steps) beats b4->c4..g4 (5 steps)
    expect(g4.path.map(squareName)).toEqual(['b4', 'a4', 'h4', 'g4']);
    expect(g4.wrapped).toBe(true);
    const c4 = legalMovesFrom(pos, sq('b4')).find((m) => squareName(m.to) === 'c4')!;
    expect(c4.wrapped).toBe(false);
  });

  it('rook is fenced in when both neighbours on the rank are friendly', () => {
    const pos = parseFen('7k/8/8/8/2NRN3/8/8/7K w - - 0 1');
    expect(targets(pos, 'd4').filter((s) => s[1] === '4')).toEqual([]);
  });

  it('bishop diagonals wrap and the 4-file-away square counts once', () => {
    const pos = parseFen('k7/8/8/8/8/8/8/B3K3 w - - 0 1');
    // up-right: b2 c3 d4 e5 f6 g7 h8; up-left: h2 g3 f4 e5 d6 c7 b8 (e5 twice)
    expect(targets(pos, 'a1')).toEqual(
      ['b2', 'c3', 'd4', 'e5', 'f6', 'g7', 'h8', 'h2', 'g3', 'f4', 'd6', 'c7', 'b8'].sort()
    );
  });

  it('queen combines both and dedupes the wrapped diagonal meeting point', () => {
    const pos = parseFen('8/1K6/8/6k1/3Q4/8/8/8 w - - 0 1');
    // rook part 14; diagonals: e5 f6 g7 h8 | c5 b6 a7 h8 | c3 b2 a1 | e3 f2 g1 => 14 - dup h8 = 13
    expect(targets(pos, 'd4')).toHaveLength(27);
  });

  it('knight jumps across the seam', () => {
    const pos = parseFen('4k3/8/8/8/8/8/8/N3K3 w - - 0 1');
    expect(targets(pos, 'a1')).toEqual(['b3', 'c2', 'g2', 'h3']);
    const h3 = legalMovesFrom(pos, sq('a1')).find((m) => squareName(m.to) === 'h3')!;
    expect(h3.wrapped).toBe(true);
    expect(wrapType(h3)).toBe('knight');
  });

  it('king adjacency wraps', () => {
    const pos = parseFen('4k3/8/8/8/K7/8/8/8 w - - 0 1');
    expect(targets(pos, 'a4')).toEqual(['a3', 'a5', 'b3', 'b4', 'b5', 'h3', 'h4', 'h5']);
  });

  it('kings may not stand next to each other across the seam', () => {
    const pos = parseFen('8/8/8/8/K5k1/8/8/8 w - - 0 1');
    // black king g4 guards h3 h4 h5, which are all a4-king neighbours
    expect(targets(pos, 'a4')).toEqual(['a3', 'a5', 'b3', 'b4', 'b5']);
  });

  it('pawns push straight and capture across the seam', () => {
    const pos = parseFen('4k3/8/8/8/8/1p5p/P7/4K3 w - - 0 1');
    expect(targets(pos, 'a2')).toEqual(['a3', 'a4', 'b3', 'h3']);
  });

  it('pawns promote to all four pieces, including on a wrapped capture', () => {
    const pos = parseFen('7r/P3k3/8/8/8/8/8/4K3 w - - 0 1');
    const moves = legalMovesFrom(pos, sq('a7'));
    expect(moves.filter((m) => squareName(m.to) === 'h8').map((m) => m.promotion).sort()).toEqual(
      ['bishop', 'knight', 'queen', 'rook']
    );
    expect(moves).toHaveLength(8); // a8 x4, h8 x4
  });
});

describe('attacks, check, pins, mate and stalemate across the seam', () => {
  it('rook gives check round the back of the board', () => {
    // White king a4, white pawn c4 blocks the direct line; Rf4 checks via g4 h4.
    const pos = parseFen('4k3/8/8/8/K1P2r2/8/8/8 w - - 0 1');
    expect(isInCheck(pos)).toBe(true);
    expect(isSquareAttacked(pos.board, sq('a4'), 'black')).toBe(true);
  });

  it('a piece is pinned through the seam', () => {
    // Black rook g1 -> h1 -> a1 (white knight) -> b1 (white king). Black knight e1 blocks the direct line.
    const pos = parseFen('7k/8/8/8/8/8/8/NK2n1r1 w - - 0 1');
    expect(isInCheck(pos)).toBe(false);
    expect(targets(pos, 'a1')).toEqual([]);
  });

  it('back-rank mate needs the wrapped flight square covered', () => {
    const open = parseFen('k7/pp6/8/8/8/8/8/4R1K1 w - - 0 1');
    const afterOpen = play(open, 'e1', 'e8');
    expect(isInCheck(afterOpen)).toBe(true);
    expect(isCheckmate(afterOpen)).toBe(false); // Ka8-h7 across the seam
    expect(targets(afterOpen, 'a8')).toEqual(['h7']);

    const closed = parseFen('k7/pp5p/8/8/8/8/8/4R1K1 w - - 0 1');
    expect(isCheckmate(play(closed, 'e1', 'e8'))).toBe(true);
  });

  it('a standard-chess stalemate is not stalemate when the seam offers an escape', () => {
    // Kh1 v Qf2: g1 g2 h2 covered, but a1 is free.
    const pos = parseFen('3k4/8/8/8/8/8/5q2/7K w - - 0 1');
    expect(isStalemate(pos)).toBe(false);
    expect(targets(pos, 'h1')).toEqual(['a1']);
  });

  it('detects a wrap-only stalemate', () => {
    // As above plus Bc3, which covers a1 (b2-a1). Qf2 covers a2 via g2 h2.
    const pos = parseFen('3k4/8/8/8/8/2b5/5q2/7K w - - 0 1');
    expect(isInCheck(pos)).toBe(false);
    expect(isStalemate(pos)).toBe(true);
  });
});

describe('castling', () => {
  const OPEN = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';

  it('castles both ways when the path is clear and safe', () => {
    const pos = parseFen(OPEN);
    expect(targets(pos, 'e1')).toEqual(expect.arrayContaining(['c1', 'g1']));
    const after = play(pos, 'e1', 'g1');
    expect(after.board[sq('g1')]).toEqual({ type: 'king', color: 'white' });
    expect(after.board[sq('f1')]).toEqual({ type: 'rook', color: 'white' });
    expect(after.board[sq('h1')]).toBeNull();
    expect(toFen(after)).toBe('r3k2r/8/8/8/8/8/8/R4RK1 b kq - 1 1');
    const qs = play(pos, 'e1', 'c1');
    expect(toFen(qs)).toBe('r3k2r/8/8/8/8/8/8/2KR3R b kq - 1 1');
  });

  it('cannot castle through a square attacked only through the seam', () => {
    // Black bishop a3 hits g1 via h2. Standard chess would allow O-O here.
    const pos = parseFen('r3k2r/8/8/8/8/b7/8/R3K2R w KQkq - 0 1');
    expect(targets(pos, 'e1')).not.toContain('g1');
  });

  it('cannot castle out of check', () => {
    const pos = parseFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    const checked = { ...pos, board: pos.board.slice() };
    checked.board[sq('e4')] = { type: 'rook', color: 'black' };
    expect(targets(checked, 'e1')).not.toContain('g1');
    expect(targets(checked, 'e1')).not.toContain('c1');
  });

  it('cannot castle when a piece stands between king and rook', () => {
    const pos = parseFen('4k3/8/8/8/8/8/8/RN2K1NR w KQ - 0 1');
    expect(targets(pos, 'e1')).not.toContain('g1');
    expect(targets(pos, 'e1')).not.toContain('c1');
  });

  it('loses rights when the king or a rook moves, or a rook is captured at home', () => {
    let pos = parseFen(OPEN);
    pos = play(pos, 'h1', 'h2');
    expect(pos.castling.whiteKingside).toBe(false);
    expect(pos.castling.whiteQueenside).toBe(true);
    // Black rook a8 takes a1 (file), killing white's queenside right too.
    pos = play(pos, 'a8', 'a1');
    expect(pos.castling.whiteQueenside).toBe(false);
    expect(pos.castling.blackQueenside).toBe(false);
    pos = parseFen(OPEN);
    pos = play(pos, 'e1', 'e2');
    expect(positionKey(pos).split(' ')[2]).toBe('kq');
  });
});

describe('en passant', () => {
  it('captures across the seam', () => {
    const pos = parseFen('4k3/p7/8/7P/8/8/8/4K3 b - - 0 1');
    const afterPush = play(pos, 'a7', 'a5');
    expect(toFen(afterPush)).toBe('4k3/8/8/p6P/8/8/8/4K3 w - a6 0 2');
    expect(targets(afterPush, 'h5')).toContain('a6');
    const afterCapture = play(afterPush, 'h5', 'a6');
    expect(afterCapture.board[sq('a5')]).toBeNull();
    expect(afterCapture.board[sq('a6')]).toEqual({ type: 'pawn', color: 'white' });
    const move = legalMovesFrom(afterPush, sq('h5')).find((m) => m.enPassant)!;
    expect(move.wrapped).toBe(true);
    expect(move.captured).toEqual({ type: 'pawn', color: 'black' });
  });

  it('records no en passant square when no pawn can capture', () => {
    const pos = parseFen('4k3/p7/8/8/8/8/8/4K3 b - - 0 1');
    expect(toFen(play(pos, 'a7', 'a5')).split(' ')[3]).toBe('-');
  });

  it('expires after one move', () => {
    const pos = parseFen('4k3/p7/8/7P/8/8/8/4K3 b - - 0 1');
    const later = play(play(play(pos, 'a7', 'a5'), 'e1', 'e2'), 'e8', 'e7');
    expect(targets(later, 'h5')).not.toContain('a6');
  });

  it('is illegal if it exposes the king', () => {
    // Rank 5: Na5 (shields h5 from the left, round the seam), rc5, Pg5, Kh5.
    // After f7-f5, gxf6 e.p. would clear f5 and g5 and open c5..h5.
    const pos = parseFen('4k3/5p2/8/N1r3PK/8/8/8/8 b - - 0 1');
    const afterPush = play(pos, 'f7', 'f5');
    expect(afterPush.epSquare).toBe(sq('f6'));
    expect(targets(afterPush, 'g5')).not.toContain('f6');
  });
});

describe('draw helpers', () => {
  it('fifty-move rule triggers at 100 half-moves', () => {
    expect(isFiftyMoveRule(parseFen('4k3/8/8/8/8/8/8/4K2R w - - 99 80'))).toBe(false);
    expect(isFiftyMoveRule(parseFen('4k3/8/8/8/8/8/8/4K2R w - - 100 80'))).toBe(true);
  });

  it.each([
    ['4k3/8/8/8/8/8/8/4K3 w - - 0 1', true], // K v K
    ['4k3/8/8/8/8/8/8/2B1K3 w - - 0 1', true], // K+B v K
    ['4k3/8/8/8/8/8/8/1N2K3 w - - 0 1', true], // K+N v K
    ['2b1k3/8/8/8/8/8/8/2B1K3 w - - 0 1', false], // bishops on c1 (dark) and c8 (light)
    ['3bk3/8/8/8/8/8/8/2B1K3 w - - 0 1', true], // c1 and d8 both dark
    ['4k3/8/8/8/8/8/8/1NN1K3 w - - 0 1', false], // two knights
    ['4k3/8/8/8/8/8/P7/4K3 w - - 0 1', false], // pawn
  ])('insufficient material for %s is %s', (fen, expected) => {
    expect(isInsufficientMaterial(parseFen(fen).board)).toBe(expected);
  });
});

describe('applyMove', () => {
  it('does not mutate its input and flips the turn and counters', () => {
    const pos = parseFen(STARTING_FEN);
    const before = toFen(pos);
    const after = play(pos, 'g1', 'f3');
    expect(toFen(pos)).toBe(before);
    expect(toFen(after)).toBe('rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 1 1');
    expect(toFen(play(after, 'e7', 'e5'))).toBe('rnbqkbnr/pppp1ppp/8/4p3/8/5N2/PPPPPPPP/RNBQKB1R w KQkq - 0 2');
  });
});

describe('perft', () => {
  it('matches hand counts from the start position', () => {
    const start = parseFen(STARTING_FEN);
    // 16 pawn moves + 4 knight moves; every wrapped knight jump lands on an own pawn.
    expect(perft(start, 1)).toBe(20);
    // 400 in standard chess, but 8 fewer here: 1.c3/1.c4 open Qd1-c2-b3-a4
    // which continues across the seam h5-g6-f7-e8, pinning the f7 pawn
    // (f6/f5 illegal); 1.g3/1.g4 open Bf1-g2-h3-a4-b5-c6-d7-e8, pinning d7.
    expect(perft(start, 2)).toBe(392);
  });

  it('every generated move leaves a position that round-trips through FEN', () => {
    const start = parseFen('r3k2r/p6p/8/1pP5/8/8/P6P/R3K2R w KQkq b6 0 1');
    for (const move of generateLegalMoves(start)) {
      const after = applyMove(start, move);
      expect(toFen(parseFen(toFen(after)))).toBe(toFen(after));
      expect(isInCheck(after, 'white')).toBe(false);
    }
  });

  // Regression snapshots: computed by this engine, then frozen so that any
  // change to move generation shows up as a diff that has to be explained.
  it.each([
    ['start depth 3', STARTING_FEN, 3, 9162],
    ['castling/ep position depth 2', 'r3k2r/p6p/8/1pP5/8/8/P6P/R3K2R w KQkq b6 0 1', 2, 293],
  ])('%s', (_name, fen, depth, expected) => {
    expect(perft(parseFen(fen), depth)).toBe(expected);
  });
});
