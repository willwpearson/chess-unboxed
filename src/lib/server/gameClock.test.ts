import { describe, expect, it } from 'vitest';
import { readClock } from './gameClock';

const NOW = Date.parse('2026-12-11T12:00:10.000Z');
const timed = {
  initial_time_sec: 60,
  increment_sec: 2,
  white_time_ms: 30_000,
  black_time_ms: 45_000,
  last_move_at: '2026-12-11T12:00:00.000Z',
  created_at: '2026-12-11T11:59:00.000Z',
};

describe('readClock', () => {
  it('is null for an untimed game', () => {
    expect(readClock({ ...timed, initial_time_sec: null }, 'white', NOW)).toBeNull();
    expect(readClock({ ...timed, increment_sec: null }, 'white', NOW)).toBeNull();
  });

  it("subtracts the time since the last move from the side's stored clock", () => {
    expect(readClock(timed, 'white', NOW)).toEqual({ remainingMs: 20_000, elapsedMs: 10_000 });
    expect(readClock(timed, 'black', NOW)).toEqual({ remainingMs: 35_000, elapsedMs: 10_000 });
  });

  it('counts from the game start before the first move, and from the initial time if unset', () => {
    const fresh = { ...timed, last_move_at: null, white_time_ms: null };
    expect(readClock(fresh, 'white', NOW)).toEqual({ remainingMs: -10_000, elapsedMs: 70_000 });
  });

  it('goes negative once the flag has fallen, and never counts negative elapsed time', () => {
    expect(readClock(timed, 'white', NOW + 25_000)!.remainingMs).toBe(-5_000);
    expect(readClock(timed, 'white', Date.parse(timed.last_move_at) - 500)).toEqual({ remainingMs: 30_000, elapsedMs: 0 });
  });
});
