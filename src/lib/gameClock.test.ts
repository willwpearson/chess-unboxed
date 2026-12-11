import { describe, expect, it } from 'vitest';
import {
  clockStateFromRow,
  endedOnTime,
  FLAG_CLAIM_MARGIN_MS,
  flaggedSide,
  readClock,
  readClocks,
  ServerClockOffset,
} from './gameClock';
import { LAG_CREDIT_CAP_MS } from './lagCompensation';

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

const running = { ...timed, turn: 'white', status: 'in_progress', ended_at: null };

describe('clockStateFromRow', () => {
  it('keeps only the clock fields, defaulting missing ones to null', () => {
    expect(clockStateFromRow({ ...running, moves: ['e4'], white_player_id: 'u1' })).toEqual(running);
    expect(clockStateFromRow({}).initial_time_sec).toBeNull();
  });
});

describe('readClocks', () => {
  it('is null for an untimed game', () => {
    expect(readClocks({ ...running, initial_time_sec: null }, NOW)).toBeNull();
  });

  it('runs only the side to move', () => {
    expect(readClocks(running, NOW)).toEqual({ white: 20_000, black: 45_000 });
    expect(readClocks({ ...running, turn: 'black' }, NOW)).toEqual({ white: 30_000, black: 35_000 });
  });

  it('never shows less than zero', () => {
    expect(readClocks(running, NOW + 60_000)!.white).toBe(0);
  });

  it("stops a finished game's clock at ended_at", () => {
    const finished = { ...running, status: 'completed', ended_at: '2026-12-11T12:00:05.000Z' };
    expect(readClocks(finished, NOW + 60_000)).toEqual({ white: 25_000, black: 45_000 });
  });

  it('falls back to the initial time for an unset clock', () => {
    expect(readClocks({ ...running, black_time_ms: null }, NOW)!.black).toBe(60_000);
  });
});

describe('flaggedSide', () => {
  const flagAt = NOW + 20_000 + LAG_CREDIT_CAP_MS + FLAG_CLAIM_MARGIN_MS;

  it('waits out the lag allowance and margin before naming the side to move', () => {
    expect(flaggedSide(running, NOW + 20_000)).toBeNull();
    expect(flaggedSide(running, flagAt - 1)).toBeNull();
    expect(flaggedSide(running, flagAt)).toBe('white');
    expect(flaggedSide({ ...running, turn: 'black' }, flagAt)).toBeNull();
  });

  it('is null for a finished or untimed game', () => {
    expect(flaggedSide({ ...running, status: 'completed' }, flagAt)).toBeNull();
    expect(flaggedSide({ ...running, increment_sec: null }, flagAt)).toBeNull();
  });
});

describe('endedOnTime', () => {
  const endedAt = (ms: number) => new Date(Date.parse(timed.last_move_at) + ms).toISOString();

  it('is true when the loser was to move and their clock had run out', () => {
    // White had 30s; a claim lands at least 500ms past zero.
    expect(endedOnTime({ ...running, status: 'completed', ended_at: endedAt(30_600) }, 'white')).toBe(true);
    // The move route flags with up to the lag credit still on the raw clock.
    expect(endedOnTime({ ...running, status: 'completed', ended_at: endedAt(29_600) }, 'white')).toBe(true);
  });

  it('is false for a resignation with time left, or by the side not to move', () => {
    expect(endedOnTime({ ...running, status: 'completed', ended_at: endedAt(10_000) }, 'white')).toBe(false);
    expect(endedOnTime({ ...running, status: 'completed', ended_at: endedAt(60_000) }, 'black')).toBe(false);
  });

  it('is false without an end time or a clock', () => {
    expect(endedOnTime({ ...running, status: 'completed' }, 'white')).toBe(false);
    expect(endedOnTime({ ...running, initial_time_sec: null, ended_at: endedAt(60_000) }, 'white')).toBe(false);
  });
});

describe('ServerClockOffset', () => {
  it('estimates the offset from the midpoint of the round trip', () => {
    const offset = new ServerClockOffset();
    expect(offset.value).toBe(0);
    offset.add(1_000, 1_200, 5_100);
    expect(offset.value).toBe(4_000);
  });

  it('keeps the sample with the shortest round trip', () => {
    const offset = new ServerClockOffset();
    offset.add(1_000, 1_100, 5_050); // rtt 100 → 4000
    offset.add(2_000, 2_800, 9_000); // rtt 800, ignored
    expect(offset.value).toBe(4_000);
    offset.add(3_000, 3_020, 7_510); // rtt 20 → 4500
    expect(offset.value).toBe(4_500);
  });

  it('ignores responses without a timestamp, and resets', () => {
    const offset = new ServerClockOffset();
    offset.add(1_000, 1_100, undefined as unknown as number);
    expect(offset.value).toBe(0);
    offset.add(1_000, 1_100, 5_050);
    offset.reset();
    expect(offset.value).toBe(0);
  });
});
