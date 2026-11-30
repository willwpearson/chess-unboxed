import { describe, expect, it } from 'vitest';
import { gameLogContext } from './gameLogContext';
import { replayMoves } from '@/lib/wrapNotation';

describe('gameLogContext', () => {
  it('summarises a game row with its moves as a UCI string', () => {
    const ctx = gameLogContext({
      id: 'g1',
      mode: 'ranked',
      variant: 'unboxed',
      status: 'in_progress',
      turn: 'black',
      fen: 'k7/4P3/8/8/8/8/8/K7 w - - 0 1',
      moves: [
        { from: 'e2', to: 'e4' },
        { from: 'e7', to: 'e8', promotion: 'knight' },
      ],
    });
    expect(ctx).toEqual({
      gameId: 'g1',
      mode: 'ranked',
      variant: 'unboxed',
      status: 'in_progress',
      turn: 'black',
      fen: 'k7/4P3/8/8/8/8/8/K7 w - - 0 1',
      moveCount: 2,
      moves: 'e2e4 e7e8n',
    });
  });

  it('copes with a minimal row and never includes player ids', () => {
    const ctx = gameLogContext({ id: 'g2', moves: null, white_player_id: 'u1' } as never);
    expect(ctx).toMatchObject({ gameId: 'g2', moveCount: 0, moves: '' });
    expect(JSON.stringify(ctx)).not.toContain('u1');
  });

  it('produces a move string that replays', () => {
    const moves = [{ from: 'e2', to: 'e4' }, { from: 'e7', to: 'e5' }, { from: 'g1', to: 'f3' }] as const;
    const uci = gameLogContext({ id: 'g', moves: [...moves] }).moves as string;
    const parsed = uci.split(' ').map((m) => ({ from: m.slice(0, 2), to: m.slice(2, 4) }));
    expect(replayMoves(parsed).sans).toEqual(['e4', 'e5', 'Nf3']);
  });
});
