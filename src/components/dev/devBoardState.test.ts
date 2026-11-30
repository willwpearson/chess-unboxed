import { describe, expect, it } from 'vitest';
import {
  MAX_FEN_LENGTH,
  currentFen,
  historyMoves,
  initialState,
  legalTargets,
  playMove,
  reset,
  shareLink,
  stateFromFen,
  stateFromPgn,
  status,
  undo,
  type DevBoardState,
} from './devBoardState';
import { FenError, STARTING_FEN } from '@/lib/wrapBoard';
import { NotationError } from '@/lib/wrapNotation';
import { presetFen } from '@/lib/wrapPresets';
import type { Square } from '@/types/game';

const play = (state: DevBoardState, ...moves: [Square, Square][]) =>
  moves.reduce((s, [from, to]) => playMove(s, from, to), state);

describe('loading', () => {
  it('starts from the standard position', () => {
    const s = initialState();
    expect(currentFen(s)).toBe(STARTING_FEN);
    expect(s.moves).toEqual([]);
  });

  it('loads a FEN, trimming whitespace and normalising it', () => {
    const s = stateFromFen(`  ${presetFen('ep-edge')}  `);
    expect(s.startFen).toBe(presetFen('ep-edge'));
    // Castling rights the pieces can't back up are dropped.
    expect(stateFromFen('4k3/8/8/8/8/8/8/4K3 w KQkq - 0 1').startFen).toBe('4k3/8/8/8/8/8/8/4K3 w - - 0 1');
  });

  it('rejects invalid and oversized FENs with FenError', () => {
    expect(() => stateFromFen('not a fen')).toThrow(FenError);
    expect(() => stateFromFen('x'.repeat(MAX_FEN_LENGTH + 1))).toThrow('FEN is too long');
  });

  it('loads a PGN with its moves and start position', () => {
    const s = stateFromPgn(`[FEN "${presetFen('ep-edge')}"]\n\n1... a5 2. hxa6`);
    expect(s.startFen).toBe(presetFen('ep-edge'));
    expect(s.sans).toEqual(['a5', 'hxa6']);
    expect(s.positions).toHaveLength(3);
    expect(() => stateFromPgn('1. e4 e5 2. Ke3')).toThrow(NotationError);
  });
});

describe('playing', () => {
  it('lists wrap-aware targets only for the side to move', () => {
    const s = stateFromFen(presetFen('knight-seam'));
    expect(legalTargets(s, 'a1').sort()).toEqual(['b3', 'c2', 'g2', 'h3']);
    expect(legalTargets(s, 'e8')).toEqual([]); // black, not to move
    expect(legalTargets(s, 'd4')).toEqual([]); // empty square
  });

  it('plays legal moves with SAN and ignores illegal ones', () => {
    const s = play(initialState(), ['e2', 'e4'], ['e7', 'e5'], ['g1', 'f3']);
    expect(s.sans).toEqual(['e4', 'e5', 'Nf3']);
    expect(playMove(s, 'e1', 'e3')).toBe(s); // illegal
    expect(playMove(s, 'e2', 'e4')).toBe(s); // empty square
    expect(playMove(s, 'b1', 'c3')).toBe(s); // wrong side
  });

  it('plays the en passant capture across the edge', () => {
    const s = play(stateFromFen(presetFen('ep-edge')), ['a7', 'a5'], ['h5', 'a6']);
    expect(s.sans).toEqual(['a5', 'hxa6']);
    expect(s.moves[1].wrapped).toBe(true);
    expect(currentFen(s)).toBe('4k3/8/P7/8/8/8/8/4K3 b - - 0 2');
  });

  it('promotes to a queen by default or to the chosen piece', () => {
    const s = stateFromFen(presetFen('promotion-wrap'));
    expect(playMove(s, 'a7', 'h8').sans).toEqual(['axh8=Q']);
    expect(playMove(s, 'a7', 'a8', 'knight').sans).toEqual(['a8=N']);
  });

  it('undoes and resets to the loaded position', () => {
    const start = stateFromFen(presetFen('castle-open'));
    const s = play(start, ['e1', 'g1'], ['e8', 'c8']);
    expect(s.sans).toEqual(['O-O', 'O-O-O']);
    const undone = undo(s);
    expect(undone.sans).toEqual(['O-O']);
    expect(currentFen(undone)).toBe(currentFen(playMove(start, 'e1', 'g1')));
    expect(currentFen(reset(s))).toBe(presetFen('castle-open'));
    expect(undo(start)).toBe(start);
  });
});

describe('status', () => {
  it('reports the side to move and check', () => {
    expect(status(initialState())).toEqual({ kind: 'playing', inCheck: false });
    expect(status(stateFromFen(presetFen('check-round-back')))).toEqual({ kind: 'playing', inCheck: true });
  });

  it('detects checkmate, after which nothing can move', () => {
    const s = playMove(stateFromFen(presetFen('back-rank-mate')), 'e1', 'e8');
    expect(status(s)).toEqual({ kind: 'checkmate', winner: 'white' });
    expect(legalTargets(s, 'a8')).toEqual([]);
    expect(playMove(s, 'a8', 'h7')).toBe(s);
  });

  it('detects the draws', () => {
    expect(status(stateFromFen(presetFen('wrap-stalemate')))).toEqual({ kind: 'draw', reason: 'stalemate' });
    expect(status(stateFromFen('4k3/8/8/8/8/8/8/4K3 w - - 0 1'))).toEqual({ kind: 'draw', reason: 'insufficient-material' });
    expect(status(stateFromFen('4k3/8/8/8/8/8/8/R3K3 w - - 100 80'))).toEqual({ kind: 'draw', reason: 'fifty-move-rule' });
    const shuffle: [Square, Square][] = [['g1', 'f3'], ['g8', 'f6'], ['f3', 'g1'], ['f6', 'g8']];
    const repeated = play(initialState(), ...shuffle, ...shuffle);
    expect(status(repeated)).toEqual({ kind: 'draw', reason: 'threefold-repetition' });
  });

  it('keeps play open after a rule-based draw (dead K+N v K is still testable)', () => {
    const s = stateFromFen(presetFen('knight-seam'));
    expect(status(s)).toEqual({ kind: 'draw', reason: 'insufficient-material' });
    expect(playMove(s, 'a1', 'h3').sans).toEqual(['Nh3']);
  });
});

describe('helpers', () => {
  it('converts moves to the MoveHistory shape', () => {
    const [m] = historyMoves(playMove(stateFromFen(presetFen('rook-long-way')), 'd4', 'b4'));
    expect(m).toMatchObject({ from: 'd4', to: 'b4', isWraparound: true, enPassant: false });
    expect(m.wraparoundPath).toEqual(['d4', 'e4', 'f4', 'g4', 'h4', 'a4', 'b4']);
  });

  it('builds an encoded share link', () => {
    expect(shareLink(STARTING_FEN)).toBe(
      '/dev/board?fen=rnbqkbnr%2Fpppppppp%2F8%2F8%2F8%2F8%2FPPPPPPPP%2FRNBQKBNR%20w%20KQkq%20-%200%201',
    );
  });
});
