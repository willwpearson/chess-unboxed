import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/server/authUser', () => ({ getAuthUserId: vi.fn(() => 'black-id') }));

const { POST } = await import('./route');

const params = { params: Promise.resolve({ gameId: 'game-1' }) };
const request = () => new NextRequest('http://localhost/api/games/game-1/rematch-decline', { method: 'POST' });

function game(overrides: Record<string, any> = {}) {
  return {
    id: 'game-1',
    status: 'completed',
    white_player_id: 'white-id',
    black_player_id: 'black-id',
    rematch_offered_by: 'white-id',
    rematch_game_id: null,
    ...overrides,
  };
}

describe('POST /api/games/[gameId]/rematch-decline', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it("clears the opponent's offer, guarded against it having changed", async () => {
    supabaseAdminMock.queueResults([ok(game()), ok(null)]);
    expect((await POST(request(), params)).status).toBe(200);

    const update = supabaseAdminMock.from.mock.results[1].value;
    expect(update.update).toHaveBeenCalledWith({ rematch_offered_by: null });
    expect(update.eq).toHaveBeenCalledWith('rematch_offered_by', 'white-id');
    expect(update.is).toHaveBeenCalledWith('rematch_game_id', null);
  });

  it('refuses your own offer, no offer, or a rematch that already started', async () => {
    for (const overrides of [{ rematch_offered_by: 'black-id' }, { rematch_offered_by: null }, { rematch_game_id: 'game-2' }]) {
      supabaseAdminMock.queueResult(ok(game(overrides)));
      expect((await POST(request(), params)).status).toBe(409);
    }
  });

  it('returns 500 when the update fails', async () => {
    supabaseAdminMock.queueResults([ok(game()), fail('db down')]);
    expect((await POST(request(), params)).status).toBe(500);
  });
});
