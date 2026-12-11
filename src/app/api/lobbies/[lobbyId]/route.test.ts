import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/server/authUser', () => ({ getAuthUserId: vi.fn(() => 'host') }));

const { GET } = await import('./route');

const req = () => new NextRequest('http://localhost/api/lobbies/lobby-1');
const params = { params: Promise.resolve({ lobbyId: 'lobby-1' }) };
const lobby = (o: Record<string, any> = {}) => ({
  id: 'lobby-1',
  host_id: 'host',
  invited_user_id: null,
  status: 'waiting',
  expires_at: new Date(Date.now() + 60_000).toISOString(),
  ...o,
});

describe('GET /api/lobbies/[lobbyId]', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    supabaseAdminMock.from.mockClear();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('returns an open lobby with no invitee', async () => {
    supabaseAdminMock.queueResult(ok(lobby()));
    const { data } = await (await GET(req(), params)).json();
    expect(data).toEqual({ lobby: lobby({ expires_at: expect.any(String) }), invitee: null });
    expect(supabaseAdminMock.from).toHaveBeenCalledTimes(1);
  });

  it("names the friend a challenge is waiting on", async () => {
    supabaseAdminMock.queueResults([
      ok(lobby({ invited_user_id: 'pal' })),
      ok([{ id: 'pal', username: 'pal', display_name: 'Pal' }]),
    ]);
    const { data } = await (await GET(req(), params)).json();
    expect(data.invitee).toEqual({ id: 'pal', username: 'pal', display_name: 'Pal' });
  });

  it('still returns the lobby if the name lookup fails', async () => {
    supabaseAdminMock.queueResults([ok(lobby({ invited_user_id: 'pal' })), fail('db down')]);
    const res = await GET(req(), params);
    expect(res.status).toBe(200);
    expect((await res.json()).data.invitee).toBeNull();
  });

  it('is host-only', async () => {
    supabaseAdminMock.queueResult(ok(lobby({ host_id: 'someone-else' })));
    expect((await GET(req(), params)).status).toBe(403);
  });
});
