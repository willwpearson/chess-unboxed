import { describe, expect, it } from 'vitest';
import { gameOutcomeFor, timeControlLabel } from './gameHistory';

describe('gameOutcomeFor', () => {
  it('reads wins and losses from the winner', () => {
    expect(gameOutcomeFor({ status: 'completed', winner_id: 'me' }, 'me')).toBe('win');
    expect(gameOutcomeFor({ status: 'completed', winner_id: 'them' }, 'me')).toBe('loss');
    expect(gameOutcomeFor({ status: 'abandoned', winner_id: 'me' }, 'me')).toBe('win');
  });

  it('is a draw for a completed game with no winner, aborted for an abandoned one', () => {
    expect(gameOutcomeFor({ status: 'completed', winner_id: null }, 'me')).toBe('draw');
    expect(gameOutcomeFor({ status: 'abandoned', winner_id: null }, 'me')).toBe('aborted');
  });
});

describe('timeControlLabel', () => {
  it('formats minutes plus increment', () => {
    expect(timeControlLabel(300, 3)).toBe('5+3');
    expect(timeControlLabel(60, 0)).toBe('1+0');
    expect(timeControlLabel(600, null)).toBe('10+0');
  });

  it('uses seconds when the base is not whole minutes', () => {
    expect(timeControlLabel(30, 0)).toBe('30s+0');
  });

  it('is null for untimed games', () => {
    expect(timeControlLabel(null, null)).toBeNull();
  });
});
