import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/server/authUser', () => ({ getAuthUserId: vi.fn() }));

const { POST } = await import('./route');
const { getAuthUserId } = await import('@/lib/server/authUser');

let ip = 0;
const req = (code = 'abc123') =>
  new NextRequest('http://localhost/api/lobbies/join', {
    method: 'POST',
    body: JSON.stringify({ code }),
    // A fresh IP per request keeps the IP rate limit out of the way.
    headers: { 'x-forwarded-for': `10.0.0.${++ip}` },
  });
const lobby = (o: Record<string, any> = {}) => ({
  id: 'lobby-1',
  host_id: 'host',
  invite_code: 'ABC123',
  status: 'waiting',
  invited_user_id: null,
  host_color_preference: 'white',
  time_control: 'blitz',
  initial_time_sec: 300,
  increment_sec: 3,
  expires_at: new Date(Date.now() + 60_000).toISOString(),
  ...o,
});
const builders = () => supabaseAdminMock.from.mock.results.map((r) => r.value);

describe('POST /api/lobbies/join', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    supabaseAdminMock.from.mockClear();
    vi.mocked(getAuthUserId).mockResolvedValue('joiner');
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('claims an open lobby and starts the game', async () => {
    supabaseAdminMock.queueResults([ok(lobby()), ok(lobby({ status: 'active' })), ok({ id: 'game-1' }), ok(null)]);
    const res = await POST(req());
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ gameId: 'game-1', color: 'black' });
    expect(builders()[0].eq).toHaveBeenCalledWith('invite_code', 'ABC123');
    expect(builders()[1].eq).toHaveBeenCalledWith('status', 'waiting');
    expect(builders()[2].insert).toHaveBeenCalledWith(
      expect.objectContaining({ white_player_id: 'host', black_player_id: 'joiner', mode: 'private', lobby_id: 'lobby-1' })
    );
  });

  it('lets the challenged friend join a challenge', async () => {
    const challenge = lobby({ invited_user_id: 'joiner' });
    supabaseAdminMock.queueResults([ok(challenge), ok({ ...challenge, status: 'active' }), ok({ id: 'game-2' }), ok(null)]);
    expect((await POST(req())).status).toBe(200);
  });

  it('turns away anyone else holding a challenge code, before claiming it', async () => {
    supabaseAdminMock.queueResult(ok(lobby({ invited_user_id: 'someone-else' })));
    const res = await POST(req());
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/another player/);
    expect(supabaseAdminMock.from).toHaveBeenCalledTimes(1);
  });

  it('handles unknown, own, expired and taken lobbies', async () => {
    supabaseAdminMock.queueResult(fail('no row'));
    expect((await POST(req())).status).toBe(404);

    supabaseAdminMock.queueResult(ok(lobby({ host_id: 'joiner' })));
    expect((await POST(req())).status).toBe(400);

    supabaseAdminMock.queueResults([ok(lobby({ expires_at: new Date(Date.now() - 1000).toISOString() })), ok(null)]);
    expect((await POST(req())).status).toBe(410);

    supabaseAdminMock.queueResults([ok(lobby()), fail('no row')]);
    expect((await POST(req())).status).toBe(409);
  });
});
