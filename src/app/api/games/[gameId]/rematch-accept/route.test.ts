import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/server/authUser', () => ({ getAuthUserId: vi.fn(() => 'black-id') }));

const { POST } = await import('./route');

const params = { params: Promise.resolve({ gameId: 'game-1' }) };
const request = () => new NextRequest('http://localhost/api/games/game-1/rematch-accept', { method: 'POST' });

function game(overrides: Record<string, any> = {}) {
  return {
    id: 'game-1',
    mode: 'ranked',
    status: 'completed',
    white_player_id: 'white-id',
    black_player_id: 'black-id',
    initial_time_sec: 60,
    increment_sec: 0,
    time_control: 'bullet',
    rematch_offered_by: 'white-id',
    rematch_game_id: null,
    ...overrides,
  };
}

describe('POST /api/games/[gameId]/rematch-accept', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it("creates the rematch with colours swapped and returns its id", async () => {
    supabaseAdminMock.queueResults([ok(game()), ok(null), ok([{ id: 'game-1' }])]);
    const res = await POST(request(), params);
    expect(res.status).toBe(200);

    const inserted = supabaseAdminMock.from.mock.results[1].value.insert.mock.calls[0][0];
    expect(inserted).toMatchObject({ white_player_id: 'black-id', black_player_id: 'white-id', mode: 'ranked' });
    expect((await res.json()).data.gameId).toBe(inserted.id);
  });

  it('refuses when there is no offer from the opponent', async () => {
    supabaseAdminMock.queueResult(ok(game({ rematch_offered_by: null })));
    expect((await POST(request(), params)).status).toBe(409);
    supabaseAdminMock.queueResult(ok(game({ rematch_offered_by: 'black-id' })));
    expect((await POST(request(), params)).status).toBe(409);
  });

  it('returns 409 with the rematch id when it already started', async () => {
    supabaseAdminMock.queueResult(ok(game({ rematch_game_id: 'game-2' })));
    const res = await POST(request(), params);
    expect(res.status).toBe(409);
    expect((await res.json()).data.gameId).toBe('game-2');
  });

  it('returns 409 when the offer was withdrawn mid-accept', async () => {
    supabaseAdminMock.queueResults([ok(game()), ok(null), ok([]), ok(null)]);
    expect((await POST(request(), params)).status).toBe(409);
  });

  it('returns 500 when creating the game fails', async () => {
    supabaseAdminMock.queueResults([ok(game()), fail('insert failed')]);
    expect((await POST(request(), params)).status).toBe(500);
  });
});
