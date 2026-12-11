import { afterEach, describe, expect, it, vi } from 'vitest';
import { BotManager, createBotPlayer, createGame, createHumanPlayer } from './gameManager';
import type { BotDifficulty } from '@/types/game';

const players = () => ({
  white: createHumanPlayer('White', 'white'),
  black: createHumanPlayer('Black', 'black'),
});

const unboxed = (fen?: string) => createGame({ mode: 'casual', variant: 'unboxed', players: players(), fen });

describe('GameManager (unboxed)', () => {
  it('takes its starting position from the wrap engine', () => {
    const game = unboxed('r3k2r/8/8/8/8/8/8/R3K2R b Kq - 5 20');
    const { position } = game.getGameState();
    expect(position.turn).toBe('black');
    expect(position.castling).toEqual({
      whiteKingside: true, whiteQueenside: false, blackKingside: false, blackQueenside: true,
    });
    expect(position.halfmoveClock).toBe(5);
    expect(position.fullmoveNumber).toBe(20);
  });

  it('keeps getFEN() in step with the real board', () => {
    const game = unboxed();
    expect(game.makeMove('g1', 'h3').isValid).toBe(true);
    expect(game.makeMove('b8', 'a6').isValid).toBe(true);
    expect(game.getFEN()).toBe('r1bqkbnr/pppppppp/n7/8/8/7N/PPPPPPPP/RNBQKB1R w KQkq - 2 2');
    expect(game.getGameState().position.board['h3']).toEqual({ type: 'knight', color: 'white' });
  });

  it('rejects moves out of turn and illegal moves', () => {
    const game = unboxed();
    expect(game.makeMove('e7', 'e5')).toMatchObject({ isValid: false, error: 'Not your turn' });
    expect(game.makeMove('e3', 'e4')).toMatchObject({ isValid: false, error: 'No piece at source square' });
    expect(game.makeMove('e2', 'e5')).toMatchObject({ isValid: false, error: 'Invalid move' });
  });

  it('ends the game on a wrap checkmate', () => {
    const game = unboxed('k7/pp5p/8/8/8/8/8/4R1K1 w - - 0 1');
    const result = game.makeMove('e1', 'e8');
    expect(result.gameEnd).toEqual({ result: 'white-wins', reason: 'checkmate' });
    expect(game.isGameOver()).toBe(true);
  });

  it('does not end the game when the king escapes across the seam', () => {
    const game = unboxed('k7/pp6/8/8/8/8/8/4R1K1 w - - 0 1');
    expect(game.makeMove('e1', 'e8').gameEnd).toBeUndefined();
    expect(game.makeMove('a8', 'h7').isValid).toBe(true);
  });

  it('ends the game on threefold repetition', () => {
    const game = unboxed('4k3/8/8/8/8/8/8/R3K3 w - - 0 1');
    const shuffle = ['a1a2', 'e8e7', 'a2a1', 'e7e8'];
    const results = [...shuffle, ...shuffle].map((m) => game.makeMove(m.slice(0, 2), m.slice(2)));
    expect(results.at(-1)!.gameEnd).toEqual({ result: 'draw', reason: 'threefold-repetition' });
  });

  it('ends the game on the fifty-move rule', () => {
    const game = unboxed('4k3/8/8/8/8/8/8/R3K3 w - - 99 80');
    expect(game.makeMove('a1', 'a2').gameEnd).toEqual({ result: 'draw', reason: 'fifty-move-rule' });
  });

  it('ends the game on insufficient material after a capture', () => {
    // Nc3xa2 leaves K+N v K.
    const game = unboxed('4k3/8/8/8/8/2N5/r7/4K3 w - - 0 1');
    expect(game.makeMove('c3', 'a2').gameEnd).toEqual({ result: 'draw', reason: 'insufficient-material' });
  });

  it('ends the game on a wrap-only stalemate', () => {
    // Black's Qe2-f2 leaves Kh1 with g1/g2/h2 covered by the queen and a1/a2 by Bc3 and Qf2.
    const game = unboxed('3k4/8/8/8/8/2b5/4q3/7K b - - 0 1');
    expect(game.makeMove('e2', 'f2').gameEnd).toEqual({ result: 'draw', reason: 'stalemate' });
  });
});

describe('BotManager', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const think = async (bot: BotManager) => {
    vi.useFakeTimers();
    const pending = bot.generateMove();
    await vi.runAllTimersAsync();
    return pending;
  };

  it('Intermediate prefers captures (difficulty names match the UI)', async () => {
    // White's only capture is Nb1xa3; Intermediate should pick it every time.
    const game = unboxed('4k3/8/8/8/8/p7/8/1N2K3 w - - 0 1');
    const bot = new BotManager(game, 'Intermediate');
    for (let i = 0; i < 5; i++) {
      const move = await think(bot);
      expect(move).toMatchObject({ from: 'b1', to: 'a3' });
    }
  });

  it.each<BotDifficulty>(['Beginner', 'Intermediate', 'Advanced', 'Grandmaster'])(
    '%s returns a legal move',
    async (difficulty) => {
      const game = unboxed();
      const move = await think(new BotManager(game, difficulty));
      expect(move).not.toBeNull();
      expect(game.makeMove(move!.from, move!.to).isValid).toBe(true);
    }
  );

  it('rates bots by difficulty', () => {
    expect(createBotPlayer('Bot', 'black', 'Beginner').rating).toBe(800);
    expect(createBotPlayer('Bot', 'black', 'Grandmaster').rating).toBe(2000);
  });
});

describe('GameManager.loseOnTime', () => {
  it('ends the game for the other side with a timeout reason', () => {
    const manager = unboxed();
    manager.loseOnTime('white');
    expect(manager.getGameState()).toMatchObject({ status: 'finished', result: 'black-wins', endReason: 'timeout' });
    expect(manager.isGameOver()).toBe(true);
  });
});
