import { describe, expect, it } from 'vitest';
import { buildGameReplay } from './gameReplay';
import { NotationError } from './wrapNotation';

describe('buildGameReplay', () => {
  it('returns the start position for a game with no moves', () => {
    const replay = buildGameReplay([]);
    expect(replay.boards).toHaveLength(1);
    expect(replay.turns).toEqual(['white']);
    expect(replay.boards[0].e1).toMatchObject({ type: 'king', color: 'white' });
    expect(replay.boards[0].e4).toBeNull();
  });

  it('has one more board than moves, each showing the position after that ply', () => {
    const replay = buildGameReplay([
      { from: 'e2', to: 'e4' },
      { from: 'e7', to: 'e5' },
    ] as any);
    expect(replay.boards).toHaveLength(3);
    expect(replay.sans).toEqual(['e4', 'e5']);
    expect(replay.turns).toEqual(['white', 'black', 'white']);
    expect(replay.boards[1].e2).toBeNull();
    expect(replay.boards[1].e4).toMatchObject({ type: 'pawn', color: 'white' });
    expect(replay.boards[1].e7).toMatchObject({ type: 'pawn', color: 'black' });
    expect(replay.boards[2].e5).toMatchObject({ type: 'pawn', color: 'black' });
    // Earlier boards are untouched by later moves.
    expect(replay.boards[0].e4).toBeNull();
  });

  it('replays a move across the wrap edge', () => {
    // Files a and h are adjacent, so the h4 pawn attacks a5 across the edge.
    const replay = buildGameReplay([
      { from: 'h2', to: 'h4' },
      { from: 'a7', to: 'a5' },
      { from: 'h4', to: 'a5' },
    ] as any);
    expect(replay.sans).toHaveLength(3);
    expect(replay.boards[3].h4).toBeNull();
    expect(replay.boards[3].a5).toMatchObject({ type: 'pawn', color: 'white' });
  });

  it('throws on a move that is not legal', () => {
    expect(() => buildGameReplay([{ from: 'e2', to: 'e5' }] as any)).toThrow(NotationError);
  });
});
