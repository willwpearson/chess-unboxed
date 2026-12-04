import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/server/authUser', () => ({ getAuthUserId: vi.fn(() => 'white-id') }));

const { POST } = await import('./route');

const params = { params: Promise.resolve({ gameId: 'game-1' }) };
const request = () => new NextRequest('http://localhost/api/games/game-1/rematch-offer', { method: 'POST' });

function game(overrides: Record<string, any> = {}) {
  return {
    id: 'game-1',
    mode: 'casual',
    status: 'completed',
    white_player_id: 'white-id',
    black_player_id: 'black-id',
    initial_time_sec: 300,
    increment_sec: 0,
    time_control: 'blitz',
    rematch_offered_by: null,
    rematch_game_id: null,
    ...overrides,
  };
}

describe('POST /api/games/[gameId]/rematch-offer', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('records a new offer, only while no rematch is linked', async () => {
    supabaseAdminMock.queueResults([ok(game()), ok(null)]);
    const res = await POST(request(), params);
    expect(res.status).toBe(200);
    expect((await res.json()).data.gameId).toBeNull();

    const update = supabaseAdminMock.from.mock.results[1].value;
    expect(update.update).toHaveBeenCalledWith({ rematch_offered_by: 'white-id' });
    expect(update.is).toHaveBeenCalledWith('rematch_game_id', null);
  });

  it('is a no-op when you already offered', async () => {
    supabaseAdminMock.queueResult(ok(game({ rematch_offered_by: 'white-id' })));
    expect((await POST(request(), params)).status).toBe(200);
    expect(supabaseAdminMock.from).toHaveBeenCalledTimes(1);
  });

  it("starts the rematch when the opponent had already offered", async () => {
    supabaseAdminMock.queueResults([ok(game({ rematch_offered_by: 'black-id' })), ok(null), ok([{ id: 'game-1' }])]);
    const res = await POST(request(), params);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.gameId).toBe(supabaseAdminMock.from.mock.results[1].value.insert.mock.calls[0][0].id);
  });

  it('returns the existing rematch when one already started', async () => {
    supabaseAdminMock.queueResult(ok(game({ rematch_game_id: 'game-2' })));
    const res = await POST(request(), params);
    expect(res.status).toBe(409);
    expect((await res.json()).data.gameId).toBe('game-2');
  });

  it('refuses while the game is in progress, and for bot games', async () => {
    supabaseAdminMock.queueResult(ok(game({ status: 'in_progress' })));
    expect((await POST(request(), params)).status).toBe(409);
    supabaseAdminMock.queueResult(ok(game({ mode: 'bot' })));
    expect((await POST(request(), params)).status).toBe(409);
  });

  it('returns 500 when recording the offer fails', async () => {
    supabaseAdminMock.queueResults([ok(game()), fail('db down')]);
    expect((await POST(request(), params)).status).toBe(500);
  });
});
