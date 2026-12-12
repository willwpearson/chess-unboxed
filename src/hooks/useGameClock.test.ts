import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useGameClock, CLOCK_TICK_MS } from './useGameClock';
import { CLAIM_RETRY_MS, FLAG_CLAIM_MARGIN_MS, type GameClockState } from '@/lib/gameClock';
import { LAG_CREDIT_CAP_MS } from '@/lib/lagCompensation';

const START = Date.parse('2026-12-11T12:00:00.000Z');

function clock(overrides: Partial<GameClockState> = {}): GameClockState {
  return {
    initial_time_sec: 60,
    increment_sec: 0,
    white_time_ms: 10_000,
    black_time_ms: 50_000,
    last_move_at: new Date(START).toISOString(),
    created_at: new Date(START - 60_000).toISOString(),
    turn: 'white',
    status: 'in_progress',
    ended_at: null,
    ...overrides,
  };
}

const PAST_FLAG_MS = 10_000 + LAG_CREDIT_CAP_MS + FLAG_CLAIM_MARGIN_MS;

describe('useGameClock', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('is null without a clock or for an untimed game', () => {
    expect(renderHook(() => useGameClock(null)).result.current).toBeNull();
    expect(renderHook(() => useGameClock(clock({ initial_time_sec: null }))).result.current).toBeNull();
  });

  it('counts down only the side to move', () => {
    const { result } = renderHook(() => useGameClock(clock()));
    expect(result.current).toEqual({ white: 10_000, black: 50_000 });

    act(() => {
      vi.advanceTimersByTime(3_000);
    });
    expect(result.current!.white).toBeLessThanOrEqual(7_000 + CLOCK_TICK_MS);
    expect(result.current!.white).toBeGreaterThanOrEqual(7_000);
    expect(result.current!.black).toBe(50_000);
  });

  it('applies the server offset', () => {
    const { result } = renderHook(() => useGameClock(clock(), { serverOffsetMs: 4_000 }));
    expect(result.current!.white).toBe(6_000);
  });

  it('re-syncs when the clock changes', () => {
    const { result, rerender } = renderHook(({ c }) => useGameClock(c), { initialProps: { c: clock() } });
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    rerender({ c: clock({ turn: 'black', white_time_ms: 8_000, last_move_at: new Date(START + 2_000).toISOString() }) });
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(result.current!.white).toBe(8_000);
    expect(result.current!.black).toBeLessThan(50_000);
  });

  it("doesn't tick a finished game", () => {
    const finished = clock({ status: 'completed', ended_at: new Date(START + 4_000).toISOString() });
    const { result } = renderHook(() => useGameClock(finished));
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(result.current).toEqual({ white: 6_000, black: 50_000 });
  });

  it('calls onFlag once the side to move is past the claim threshold, then repeats it', () => {
    const onFlag = vi.fn();
    renderHook(() => useGameClock(clock(), { onFlag }));

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onFlag).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(PAST_FLAG_MS - 10_000 + CLOCK_TICK_MS);
    });
    expect(onFlag).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(CLAIM_RETRY_MS);
    });
    expect(onFlag).toHaveBeenCalledTimes(2);
  });

  it('stops claiming once the game ends', () => {
    const onFlag = vi.fn();
    const { rerender } = renderHook(({ c }) => useGameClock(c, { onFlag }), { initialProps: { c: clock() } });
    act(() => {
      vi.advanceTimersByTime(PAST_FLAG_MS + CLOCK_TICK_MS);
    });
    expect(onFlag).toHaveBeenCalledTimes(1);

    rerender({ c: clock({ status: 'completed', ended_at: new Date(Date.now()).toISOString() }) });
    act(() => {
      vi.advanceTimersByTime(CLAIM_RETRY_MS * 3);
    });
    expect(onFlag).toHaveBeenCalledTimes(1);
  });
});
