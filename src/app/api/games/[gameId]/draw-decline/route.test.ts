import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/server/authUser', () => ({ getAuthUserId: vi.fn(() => 'white-id') }));

const { POST } = await import('./route');

const params = { params: Promise.resolve({ gameId: 'game-1' }) };
const request = () => new NextRequest('http://localhost/api/games/game-1/draw-decline', { method: 'POST' });

function game(overrides: Record<string, any> = {}) {
  return { id: 'game-1', status: 'in_progress', white_player_id: 'white-id', black_player_id: 'black-id', draw_offered_by: 'black-id', ...overrides };
}

describe('POST /api/games/[gameId]/draw-decline', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it("clears the opponent's draw offer", async () => {
    supabaseAdminMock.queueResults([ok(game()), ok(null)]);
    const res = await POST(request(), params);
    expect(res.status).toBe(200);

    const update = supabaseAdminMock.from.mock.results[1].value;
    expect(update.update).toHaveBeenCalledWith({ draw_offered_by: null });
    expect(update.eq).toHaveBeenCalledWith('draw_offered_by', 'black-id');
  });

  it('refuses to decline your own offer', async () => {
    supabaseAdminMock.queueResult(ok(game({ draw_offered_by: 'white-id' })));
    expect((await POST(request(), params)).status).toBe(409);
  });

  it('refuses when there is no offer', async () => {
    supabaseAdminMock.queueResult(ok(game({ draw_offered_by: null })));
    expect((await POST(request(), params)).status).toBe(409);
  });

  it('refuses once the game is over', async () => {
    supabaseAdminMock.queueResult(ok(game({ status: 'completed' })));
    expect((await POST(request(), params)).status).toBe(409);
  });

  it('returns 500 when the update fails', async () => {
    supabaseAdminMock.queueResults([ok(game()), fail('db down')]);
    expect((await POST(request(), params)).status).toBe(500);
  });
});
