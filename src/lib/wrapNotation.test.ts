import { describe, expect, it } from 'vitest';
import {
  MAX_PGN_LENGTH,
  NotationError,
  WRAP_MARKER,
  generatePgn,
  moveToSan,
  parsePgn,
  pgnInfoForGame,
  replayMoves,
  sanToMove,
  toPgnResult,
  type MoveInput,
} from './wrapNotation';
import {
  STARTING_FEN,
  applyMove,
  generateLegalMoves,
  parseFen,
  squareIndex,
  squareName,
  toFen,
  type WrapMove,
  type WrapPosition,
} from './wrapBoard';

/** The legal move from→to (first promotion option if several). */
function legal(pos: WrapPosition, from: string, to: string): WrapMove {
  const move = generateLegalMoves(pos).find(
    (m) => m.from === squareIndex(from) && m.to === squareIndex(to),
  );
  if (!move) throw new Error(`${from}-${to} not legal in ${toFen(pos)}`);
  return move;
}

/** En passant across the edge: after ...a7-a5, White's h5 pawn can take on a6. */
const EP_EDGE_FEN = '4k3/p7/8/7P/8/8/8/4K3 b - - 0 1';
const afterA7A5 = () => {
  const pos = parseFen(EP_EDGE_FEN);
  return applyMove(pos, legal(pos, 'a7', 'a5'));
};

const san = (fen: string, from: string, to: string, opts?: { wrapMarker?: boolean }) => {
  const pos = parseFen(fen);
  return moveToSan(pos, legal(pos, from, to), opts);
};

/** Deterministic pseudo-random game: returns the moves and every position. */
function randomGame(seed: number, plies: number): { moves: WrapMove[]; positions: WrapPosition[] } {
  let state = seed;
  const rand = () => {
    state = (state * 1103515245 + 12345) % 2 ** 31;
    return state / 2 ** 31;
  };
  let pos = parseFen(STARTING_FEN);
  const moves: WrapMove[] = [];
  const positions = [pos];
  for (let i = 0; i < plies; i++) {
    const options = generateLegalMoves(pos);
    if (options.length === 0) break;
    const move = options[Math.floor(rand() * options.length)];
    moves.push(move);
    pos = applyMove(pos, move);
    positions.push(pos);
  }
  return { moves, positions };
}

const toInput = (m: WrapMove): MoveInput => ({
  from: squareName(m.from),
  to: squareName(m.to),
  promotion: m.promotion,
});

describe('moveToSan', () => {
  it('renders ordinary moves as standard SAN', () => {
    expect(san(STARTING_FEN, 'e2', 'e4')).toBe('e4');
    expect(san(STARTING_FEN, 'g1', 'f3')).toBe('Nf3');
  });

  it('disambiguates against rivals that only reach the square through the wrap', () => {
    // Ra1 reaches h1 by stepping left across the seam; Rc1 goes right.
    const fen = '4k3/8/8/8/8/7K/8/R1R5 w - - 0 1';
    expect(san(fen, 'a1', 'h1')).toBe('Rah1');
    expect(san(fen, 'c1', 'h1')).toBe('Rch1');
  });

  it('uses the rank when the file is shared, and the full square when both are', () => {
    expect(san('4k3/8/8/R7/8/8/8/R3K3 w - - 0 1', 'a1', 'a3')).toBe('R1a3');
    // Queens c5, e5 and e3 all reach d4 diagonally.
    const fen = '6k1/8/8/2Q1Q3/8/4Q3/8/7K w - - 0 1';
    expect(san(fen, 'e5', 'd4')).toBe('Qe5d4');
    expect(san(fen, 'c5', 'd4')).toBe('Qcd4');
    expect(san(fen, 'e3', 'd4')).toBe('Q3d4');
  });

  it('writes pawn captures across the edge with the origin file', () => {
    const pos = afterA7A5();
    const ep = legal(pos, 'h5', 'a6');
    expect(ep.enPassant).toBe(true);
    expect(moveToSan(pos, ep)).toBe('hxa6');
    expect(moveToSan(pos, ep, { wrapMarker: true })).toBe(`hxa6${WRAP_MARKER}`);
  });

  it('only adds the wrap marker to wrapped moves, before any check sign', () => {
    // Long-way rook: d4 to b4 is only reachable round the right edge.
    const fen = '7k/8/8/8/2pR4/8/8/7K w - - 0 1';
    expect(san(fen, 'd4', 'b4', { wrapMarker: true })).toBe(`Rb4${WRAP_MARKER}`);
    expect(san(fen, 'd4', 'c4', { wrapMarker: true })).toBe('Rxc4');
    expect(san('k7/8/8/8/8/8/8/1R4K1 w - - 0 1', 'b1', 'a1', { wrapMarker: true })).toBe('Ra1+');
    // Rc1 can only reach a1 rightward round the edge (Kb1 blocks the short way).
    expect(san('k7/8/8/8/8/8/8/1KR5 w - - 0 1', 'c1', 'a1', { wrapMarker: true })).toBe(`Ra1${WRAP_MARKER}+`);
  });

  it('renders castling, promotion, check and mate', () => {
    const castle = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    expect(san(castle, 'e1', 'g1')).toBe('O-O');
    expect(san(castle, 'e1', 'c1')).toBe('O-O-O');
    expect(san('k7/4P3/8/8/8/8/8/K7 w - - 0 1', 'e7', 'e8')).toBe('e8=Q+');
    // Back-rank mate: the wrapped flight square h8 is covered too.
    expect(san('k7/pp5p/8/8/8/8/8/4R1K1 w - - 0 1', 'e1', 'e8')).toBe('Re8#');
  });
});

describe('sanToMove', () => {
  const start = parseFen(STARTING_FEN);

  it('finds the move, ignoring check, annotations, markers and e.p.', () => {
    expect(squareName(sanToMove(start, 'Nf3!?').to)).toBe('f3');
    expect(squareName(sanToMove(start, 'e4+').to)).toBe('e4');
    const fen = '7k/8/8/8/2pR4/8/8/7K w - - 0 1';
    expect(squareName(sanToMove(parseFen(fen), `Rb4${WRAP_MARKER}`).to)).toBe('b4');
    expect(sanToMove(afterA7A5(), 'hxa6 e.p.').enPassant).toBe(true);
  });

  it('accepts over-disambiguation and 0-0 castling', () => {
    expect(squareName(sanToMove(start, 'Ng1f3').from)).toBe('g1');
    const castle = parseFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    expect(sanToMove(castle, '0-0-0').castling).toBe('queenside');
    expect(sanToMove(castle, 'O-O').castling).toBe('kingside');
  });

  it('picks the requested promotion piece', () => {
    const pos = parseFen('k7/4P3/8/8/8/8/8/K7 w - - 0 1');
    expect(sanToMove(pos, 'e8=N').promotion).toBe('knight');
    expect(sanToMove(pos, 'e8Q').promotion).toBe('queen');
  });

  it('rejects unreadable, illegal and ambiguous moves', () => {
    expect(() => sanToMove(start, 'hello')).toThrow(NotationError);
    expect(() => sanToMove(start, 'Ke2')).toThrow(/Illegal/);
    expect(() => sanToMove(parseFen('k7/4P3/8/8/8/8/8/K7 w - - 0 1'), 'e8')).toThrow(/Illegal/);
    expect(() => sanToMove(parseFen('4k3/8/8/8/8/7K/8/R1R5 w - - 0 1'), 'Rh1')).toThrow(/Ambiguous/);
  });

  it('treats a pawn move without "x" as a push, never a capture', () => {
    // Only the e4 pawn exists: it can push to e5 or take on d5; nothing pushes to d5.
    const pos = parseFen('4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1');
    expect(sanToMove(pos, 'exd5').captured?.type).toBe('pawn');
    expect(sanToMove(pos, 'e5').captured).toBeUndefined();
    expect(() => sanToMove(pos, 'd5')).toThrow(/Illegal/);
  });

  it('round-trips every legal move in random wrap games', () => {
    for (const seed of [1, 7, 42, 2026]) {
      const { positions } = randomGame(seed, 80);
      for (const pos of positions) {
        for (const move of generateLegalMoves(pos)) {
          const parsed = sanToMove(pos, moveToSan(pos, move));
          expect([parsed.from, parsed.to, parsed.promotion]).toEqual([move.from, move.to, move.promotion]);
        }
      }
    }
  });
});

describe('replayMoves', () => {
  it('returns SAN and positions for stored from/to moves', () => {
    const replay = replayMoves([
      { from: 'e2', to: 'e4' },
      { from: 'e7', to: 'e5' },
      { from: 'g1', to: 'f3' },
    ]);
    expect(replay.sans).toEqual(['e4', 'e5', 'Nf3']);
    expect(replay.positions).toHaveLength(4);
  });

  it('promotes to a queen when no piece is given, like the engine', () => {
    const replay = replayMoves([{ from: 'e7', to: 'e8' }], 'k7/4P3/8/8/8/8/8/K7 w - - 0 1');
    expect(replay.moves[0].promotion).toBe('queen');
  });

  it('names the ply of an illegal move', () => {
    expect(() => replayMoves([{ from: 'e2', to: 'e4' }, { from: 'e2', to: 'e3' }])).toThrow('1... e2-e3 is not legal');
    expect(() => replayMoves([{ from: 'e7', to: 'e5' }])).toThrow(NotationError);
  });

  it('rejects a bad start FEN as a NotationError', () => {
    expect(() => replayMoves([], 'not a fen')).toThrow(/Invalid FEN/);
  });
});

describe('generatePgn', () => {
  it('writes the seven tag roster, the Variant tag and numbered movetext', () => {
    const pgn = generatePgn(
      [{ from: 'e2', to: 'e4' }, { from: 'e7', to: 'e5' }],
      { white: 'Alice', black: 'Bob', result: '1-0', date: new Date('2026-11-30T12:00:00Z') },
    );
    expect(pgn).toContain('[Date "2026.11.30"]');
    expect(pgn).toContain('[White "Alice"]');
    expect(pgn).toContain('[Result "1-0"]');
    expect(pgn).toContain('[Variant "Chess Unboxed"]');
    expect(pgn).not.toContain('[FEN');
    expect(pgn.trim().endsWith('1. e4 e5 1-0')).toBe(true);
  });

  it('adds SetUp/FEN and a "N..." number when the game starts elsewhere with Black', () => {
    const fen = '4k3/p7/8/7P/8/8/8/4K3 b - - 0 1';
    const pgn = generatePgn([{ from: 'a7', to: 'a5' }, { from: 'h5', to: 'a6' }], { white: 'W', black: 'B', startFen: fen });
    expect(pgn).toContain('[SetUp "1"]');
    expect(pgn).toContain(`[FEN "${fen}"]`);
    expect(pgn).toContain('1... a5 2. hxa6 *');
  });

  it('escapes quotes and backslashes and drops newlines in tag values', () => {
    const pgn = generatePgn([], { white: 'Evil "Name"\\', black: 'Line\nBreak' });
    expect(pgn).toContain('[White "Evil \\"Name\\"\\\\"]');
    expect(pgn).toContain('[Black "Line Break"]');
    expect(parsePgn(pgn).headers.White).toBe('Evil "Name"\\');
  });

  it('keeps movetext lines within 80 characters', () => {
    const { moves } = randomGame(3, 120);
    const pgn = generatePgn(moves.map(toInput), { white: 'W', black: 'B' });
    const movetext = pgn.split('\n\n')[1];
    for (const line of movetext.split('\n')) expect(line.length).toBeLessThanOrEqual(80);
  });
});

describe('toPgnResult / pgnInfoForGame', () => {
  it('maps game results to PGN results', () => {
    expect(toPgnResult('white-wins')).toBe('1-0');
    expect(toPgnResult('black-wins')).toBe('0-1');
    expect(toPgnResult('draw')).toBe('1/2-1/2');
    expect(toPgnResult('ongoing')).toBe('*');
    expect(toPgnResult(undefined)).toBe('*');
  });

  it('builds tag values from a stored game', () => {
    const info = pgnInfoForGame({
      players: {
        white: { id: '1', name: 'Alice', color: 'white', isBot: false },
        black: { id: '2', name: 'Bot', color: 'black', isBot: true },
      },
      result: 'black-wins',
      createdAt: Date.UTC(2026, 10, 30),
    });
    expect(info).toMatchObject({ white: 'Alice', black: 'Bot', result: '0-1' });
    expect(generatePgn([], info)).toContain('[Date "2026.11.30"]');
  });
});

describe('parsePgn', () => {
  it('round-trips random wrap games through PGN', () => {
    for (const seed of [5, 11, 99, 12345]) {
      const { moves, positions } = randomGame(seed, 150);
      const pgn = generatePgn(moves.map(toInput), { white: 'W', black: 'B', result: '1/2-1/2' });
      const game = parsePgn(pgn);
      expect(game.moves.map(toInput)).toEqual(moves.map(toInput));
      expect(game.finalFen).toBe(toFen(positions[positions.length - 1]));
      expect(game.result).toBe('1/2-1/2');
      // Exporting again gives identical movetext.
      expect(generatePgn(game.moves.map(toInput), { white: 'W', black: 'B', result: '1/2-1/2' }).split('\n\n')[1])
        .toBe(pgn.split('\n\n')[1]);
    }
  });

  it('round-trips a game that starts from a FEN', () => {
    const fen = '4k3/p7/8/7P/8/8/8/4K3 b - - 0 1';
    const game = parsePgn(generatePgn([{ from: 'a7', to: 'a5' }, { from: 'h5', to: 'a6' }], { white: 'W', black: 'B', startFen: fen }));
    expect(game.startFen).toBe(fen);
    expect(game.sans).toEqual(['a5', 'hxa6']);
  });

  it('ignores comments, variations, NAGs, wrap markers and attached move numbers', () => {
    const game = parsePgn(`[Event "x"]
1.e4 {best by test} e5 $1 (1... c5 2. Nf3 (2. c3)) 2.Nf3 ; line comment
2...Nc6 3.Bb5${WRAP_MARKER} a6 1-0`);
    expect(game.sans).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6']);
    expect(game.result).toBe('1-0');
  });

  it('accepts a PGN with no tags or Variant tag, case-insensitively matching Unboxed', () => {
    expect(parsePgn('1. e4 *').sans).toEqual(['e4']);
    expect(parsePgn('[Variant "chess unboxed"]\n\n1. d4').result).toBe('*');
  });

  it('rejects other variants, bad tags, bad FENs and unbalanced movetext', () => {
    expect(() => parsePgn('[Variant "Chess960"]\n\n1. e4')).toThrow(/Unsupported variant/);
    expect(() => parsePgn('[White Alice]\n\n1. e4')).toThrow(/Malformed tag/);
    expect(() => parsePgn('[FEN "garbage"]\n\n1. e4')).toThrow(/Invalid FEN/);
    expect(() => parsePgn('1. e4 (1. d4')).toThrow(/Unclosed/);
    expect(() => parsePgn('1. e4 {open')).toThrow(/Unclosed/);
    expect(() => parsePgn('1. e4 )')).toThrow(/Unbalanced/);
  });

  it('reports the ply of an illegal move', () => {
    expect(() => parsePgn('1. e4 e5 2. Ke3')).toThrow('2. Illegal move "Ke3"');
  });

  it('rejects oversized input', () => {
    expect(() => parsePgn(' '.repeat(MAX_PGN_LENGTH + 1))).toThrow(/too long/);
  });
});
