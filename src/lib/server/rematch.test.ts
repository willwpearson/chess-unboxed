import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));

const { buildRematchRow, createRematch, rematchBlocker } = await import('./rematch');

const W = 'white-id';
const B = 'black-id';

function finishedGame(overrides: Record<string, any> = {}) {
  return {
    id: 'game-1',
    mode: 'ranked',
    variant: 'unboxed',
    status: 'completed',
    white_player_id: W,
    black_player_id: B,
    time_control: 'blitz',
    initial_time_sec: 180,
    increment_sec: 2,
    rematch_offered_by: B,
    rematch_game_id: null,
    ...overrides,
  };
}

function builders() {
  return supabaseAdminMock.from.mock.results.map((r) => r.value);
}

describe('rematchBlocker', () => {
  it('allows finished and abandoned online games', () => {
    expect(rematchBlocker(finishedGame())).toBeNull();
    expect(rematchBlocker(finishedGame({ status: 'abandoned' }))).toBeNull();
  });

  it('blocks games in progress, bot games and games with an empty seat', () => {
    expect(rematchBlocker(finishedGame({ status: 'in_progress' }))).toMatch(/in progress/);
    expect(rematchBlocker(finishedGame({ mode: 'bot' }))).toMatch(/bot/i);
    expect(rematchBlocker(finishedGame({ black_player_id: null }))).toMatch(/missing/);
  });
});

describe('buildRematchRow', () => {
  it('swaps colours and keeps the mode and time control, with fresh clocks', () => {
    const now = new Date('2026-12-04T12:00:00Z');
    const row = buildRematchRow(finishedGame(), 'new-id', now);
    expect(row).toMatchObject({
      id: 'new-id',
      mode: 'ranked',
      white_player_id: B,
      black_player_id: W,
      status: 'in_progress',
      moves: [],
      time_control: 'blitz',
      initial_time_sec: 180,
      increment_sec: 2,
      white_time_ms: 180000,
      black_time_ms: 180000,
      turn: 'white',
      white_last_seen_at: now.toISOString(),
    });
    expect(row).not.toHaveProperty('lobby_id');
  });

  it('keeps untimed games untimed', () => {
    const row = buildRematchRow(finishedGame({ time_control: null, initial_time_sec: null, increment_sec: null }), 'x');
    expect(row.white_time_ms).toBeNull();
    expect(row.time_control).toBeNull();
  });
});

describe('createRematch', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('inserts the new game, then links it only while the offer still stands', async () => {
    supabaseAdminMock.queueResults([ok(null), ok([{ id: 'game-1' }])]);

    const result = await createRematch(finishedGame(), B);

    expect(result.ok).toBe(true);
    const [insert, link] = builders();
    const inserted = insert.insert.mock.calls[0][0];
    expect(result).toEqual({ ok: true, gameId: inserted.id });
    expect(link.update).toHaveBeenCalledWith({ rematch_game_id: inserted.id, rematch_offered_by: null });
    expect(link.eq).toHaveBeenCalledWith('id', 'game-1');
    expect(link.eq).toHaveBeenCalledWith('rematch_offered_by', B);
    expect(link.is).toHaveBeenCalledWith('rematch_game_id', null);
  });

  it('deletes its new game and reports offer-gone when another request linked first', async () => {
    supabaseAdminMock.queueResults([ok(null), ok([]), ok(null)]);

    const result = await createRematch(finishedGame(), B);

    expect(result).toEqual({ ok: false, reason: 'offer-gone' });
    const inserted = builders()[0].insert.mock.calls[0][0];
    expect(builders()[2].delete).toHaveBeenCalled();
    expect(builders()[2].eq).toHaveBeenCalledWith('id', inserted.id);
  });

  it('deletes its new game and reports an error when linking fails', async () => {
    supabaseAdminMock.queueResults([ok(null), fail('db down'), ok(null)]);
    expect(await createRematch(finishedGame(), B)).toEqual({ ok: false, reason: 'error' });
    expect(builders()[2].delete).toHaveBeenCalled();
  });

  it('reports an error without linking when the insert fails', async () => {
    supabaseAdminMock.queueResult(fail('insert failed'));
    expect(await createRematch(finishedGame(), B)).toEqual({ ok: false, reason: 'error' });
    expect(supabaseAdminMock.from).toHaveBeenCalledTimes(1);
  });
});
