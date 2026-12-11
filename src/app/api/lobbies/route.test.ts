import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/server/authUser', () => ({ getAuthUserId: vi.fn() }));

const { POST } = await import('./route');
const { getAuthUserId } = await import('@/lib/server/authUser');

let host = 0;
const req = (body: Record<string, unknown>) =>
  new NextRequest('http://localhost/api/lobbies', { method: 'POST', body: JSON.stringify(body) });
const blitz = { timeControl: 'blitz', initialTimeSec: 300, incrementSec: 3 };
const builders = () => supabaseAdminMock.from.mock.results.map((r) => r.value);
const insertBuilder = () => builders().find((b) => b.insert.mock.calls.length > 0);

describe('POST /api/lobbies', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    supabaseAdminMock.from.mockClear();
    // A fresh host per test keeps the per-user rate limit out of the way.
    vi.mocked(getAuthUserId).mockResolvedValue(`host-${++host}`);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('creates an open invite-code lobby', async () => {
    supabaseAdminMock.queueResults([fail('no row'), ok({ id: 'lobby-1' })]);
    const res = await POST(req(blitz));
    expect(res.status).toBe(200);
    expect((await res.json()).data.lobby.id).toBe('lobby-1');
    expect(insertBuilder().insert).toHaveBeenCalledWith(
      expect.objectContaining({ host_id: `host-${host}`, status: 'waiting', initial_time_sec: 300, invited_user_id: null })
    );
  });

  it('creates a challenge only the named friend can join', async () => {
    supabaseAdminMock.queueResults([
      ok({ id: 'friend-id' }),
      ok([{ id: 'f', requester_id: `host-${host}`, addressee_id: 'friend-id', status: 'accepted' }]),
      fail('no row'),
      ok({ id: 'lobby-2' }),
    ]);
    const res = await POST(req({ ...blitz, friendUsername: 'pal' }));
    expect(res.status).toBe(200);
    expect(builders()[0].eq).toHaveBeenCalledWith('username', 'pal');
    expect(insertBuilder().insert).toHaveBeenCalledWith(expect.objectContaining({ invited_user_id: 'friend-id' }));
  });

  it("refuses to challenge someone who isn't a friend", async () => {
    supabaseAdminMock.queueResults([ok({ id: 'x' }), ok([]), ok([])]);
    expect((await POST(req({ ...blitz, friendUsername: 'stranger' }))).status).toBe(403);

    supabaseAdminMock.queueResults([ok({ id: 'x' }), ok([{ id: 'f', requester_id: 'x', addressee_id: 'h', status: 'pending' }])]);
    expect((await POST(req({ ...blitz, friendUsername: 'pending-pal' }))).status).toBe(403);

    supabaseAdminMock.queueResult(fail('not found'));
    expect((await POST(req({ ...blitz, friendUsername: 'nobody' }))).status).toBe(403);
    expect(insertBuilder()).toBeUndefined();
  });

  it('validates the body and requires auth', async () => {
    expect((await POST(req({ timeControl: 'blitz' }))).status).toBe(400);
    vi.mocked(getAuthUserId).mockResolvedValue(null);
    expect((await POST(req(blitz))).status).toBe(401);
  });
});
