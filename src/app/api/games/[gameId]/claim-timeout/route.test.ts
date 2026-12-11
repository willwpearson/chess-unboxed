import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, fail, ok } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/server/authUser', () => ({ getAuthUserId: vi.fn() }));
const applyRankedResultMock = vi.fn().mockResolvedValue(undefined);
vi.mock('@/lib/server/applyGameResult', () => ({ applyRankedResult: applyRankedResultMock }));

const { POST } = await import('./route');
const { getAuthUserId } = await import('@/lib/server/authUser');
const { LAG_CREDIT_CAP_MS } = await import('@/lib/lagCompensation');

// Black claims that white (to move, 1s on the clock) has flagged.
const game = (thinkMs: number, o: Record<string, any> = {}) =>
  ok({
    id: 'g1',
    status: 'in_progress',
    white_player_id: 'w',
    black_player_id: 'b',
    turn: 'white',
    initial_time_sec: 60,
    increment_sec: 0,
    white_time_ms: 1000,
    black_time_ms: 60_000,
    last_move_at: new Date(Date.now() - thinkMs).toISOString(),
    created_at: new Date(Date.now() - 120_000).toISOString(),
    moves: [],
    ...o,
  });
const claim = () => POST(new NextRequest('http://localhost/api/games/g1/claim-timeout', { method: 'POST' }), { params: Promise.resolve({ gameId: 'g1' }) });

beforeEach(() => {
  supabaseAdminMock.reset();
  supabaseAdminMock.from.mockClear();
  applyRankedResultMock.mockClear();
  vi.mocked(getAuthUserId).mockResolvedValue('b');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('POST /api/games/[gameId]/claim-timeout', () => {
  it('refuses while the clock still has time', async () => {
    supabaseAdminMock.queueResult(game(500));
    expect((await claim()).status).toBe(409);
  });

  it('waits out the most lag credit the mover could still get', async () => {
    // Flag fell 200ms ago, but a move in flight could still be credited up to the cap.
    supabaseAdminMock.queueResult(game(1200));
    const res = await claim();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('Opponent has not timed out');
    expect(applyRankedResultMock).not.toHaveBeenCalled();
  });

  it('awards the game once the flag has fallen past the lag allowance', async () => {
    supabaseAdminMock.queueResults([game(1000 + LAG_CREDIT_CAP_MS + 100), ok(null)]);
    const res = await claim();
    expect(res.status).toBe(200);
    expect((await res.json()).data.winnerId).toBe('b');
    const update = supabaseAdminMock.from.mock.results[1].value.update.mock.calls[0][0];
    expect(update).toMatchObject({ status: 'completed', winner_id: 'b' });
    expect(applyRankedResultMock).toHaveBeenCalledWith(expect.objectContaining({ id: 'g1' }), 'b');
  });

  it('rejects untimed and finished games, outsiders and anonymous callers', async () => {
    supabaseAdminMock.queueResult(game(5000, { initial_time_sec: null }));
    expect((await claim()).status).toBe(400);

    supabaseAdminMock.queueResult(game(5000, { status: 'completed' }));
    expect((await claim()).status).toBe(409);

    vi.mocked(getAuthUserId).mockResolvedValue('x');
    supabaseAdminMock.queueResult(game(5000));
    expect((await claim()).status).toBe(403);

    vi.mocked(getAuthUserId).mockResolvedValue(null);
    expect((await claim()).status).toBe(401);
  });

  it('reports a failed write without awarding the game', async () => {
    supabaseAdminMock.queueResults([game(5000), fail('db down')]);
    expect((await claim()).status).toBe(500);
    expect(applyRankedResultMock).not.toHaveBeenCalled();
  });
});
