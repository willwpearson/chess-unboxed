import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/server/authUser', () => ({ getAuthUserId: vi.fn() }));

const { GET, POST } = await import('./route');
const { getAuthUserId } = await import('@/lib/server/authUser');

const ME = 'me';
const recent = () => new Date(Date.now() - 10_000).toISOString();
const stale = () => new Date(Date.now() - 60 * 60_000).toISOString();
const later = () => new Date(Date.now() + 10 * 60_000).toISOString();

const user = (id: string, o: Record<string, any> = {}) => ({
  id,
  username: id,
  display_name: id.toUpperCase(),
  avatar_url: null,
  current_rating: 1300,
  last_seen: recent(),
  show_online_status: true,
  ...o,
});
const friendship = (id: string, requester: string, addressee: string, status = 'accepted') => ({
  id,
  created_at: '2026-12-01T00:00:00.000Z',
  requester_id: requester,
  addressee_id: addressee,
  status,
  accepted_at: null,
});

const builders = () => supabaseAdminMock.from.mock.results.map((r) => r.value);
const getReq = () => new NextRequest('http://localhost/api/friends');
const postReq = (body: unknown) =>
  new NextRequest('http://localhost/api/friends', { method: 'POST', body: JSON.stringify(body) });

beforeEach(() => {
  supabaseAdminMock.reset();
  supabaseAdminMock.from.mockClear();
  vi.mocked(getAuthUserId).mockResolvedValue(ME);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('GET /api/friends', () => {
  it('requires a signed-in user', async () => {
    vi.mocked(getAuthUserId).mockResolvedValue(null);
    expect((await GET(getReq())).status).toBe(401);
  });

  it('returns friends with presence, requests both ways and open challenges', async () => {
    supabaseAdminMock.queueResults([
      ok(null), // touchLastSeen
      ok([friendship('f-online', ME, 'ann'), friendship('f-out', ME, 'pat', 'pending')]), // as requester
      ok([
        friendship('f-game', 'gus', ME),
        friendship('f-off', 'oli', ME),
        friendship('f-hidden', 'hid', ME),
        friendship('f-in', 'ian', ME, 'pending'),
      ]), // as addressee
      ok([
        { id: 'l1', invite_code: 'ABC123', host_id: 'gus', initial_time_sec: 300, increment_sec: 3, expires_at: later() },
        { id: 'l-old', invite_code: 'OLD111', host_id: 'ann', initial_time_sec: null, increment_sec: null, expires_at: stale() },
      ]),
      ok([user('ann'), user('pat'), user('gus'), user('oli', { last_seen: stale() }), user('hid', { show_online_status: false }), user('ian')]),
      ok([{ white_player_id: 'gus' }]), // white in progress
      ok([{ black_player_id: 'hid' }]), // black in progress
    ]);

    const res = await GET(getReq());
    expect(res.status).toBe(200);
    const { data } = await res.json();

    expect(data.friends.map((f: any) => [f.user.id, f.presence])).toEqual([
      ['ann', 'online'],
      ['gus', 'in_game'],
      ['hid', 'offline'],
      ['oli', 'offline'],
    ]);
    expect(data.friends[0].user).toEqual({ id: 'ann', username: 'ann', display_name: 'ANN', avatar_url: null, current_rating: 1300 });
    expect(data.friends[0].user).not.toHaveProperty('last_seen');
    expect(data.incoming.map((r: any) => r.user.id)).toEqual(['ian']);
    expect(data.outgoing.map((r: any) => r.user.id)).toEqual(['pat']);
    expect(data.challenges).toEqual([
      expect.objectContaining({ lobbyId: 'l1', inviteCode: 'ABC123', from: expect.objectContaining({ id: 'gus' }), initial_time_sec: 300 }),
    ]);

    const [touch, , , lobbies, users, white, black] = builders();
    expect(touch.update).toHaveBeenCalled();
    expect(lobbies.eq).toHaveBeenCalledWith('invited_user_id', ME);
    expect(lobbies.eq).toHaveBeenCalledWith('status', 'waiting');
    expect(users.eq).toHaveBeenCalledWith('is_active', true);
    expect(white.in).toHaveBeenCalledWith('white_player_id', ['ann', 'gus', 'oli', 'hid']);
    expect(black.eq).toHaveBeenCalledWith('status', 'in_progress');
  });

  it('drops friends whose accounts are gone and skips the game lookup with no friends', async () => {
    supabaseAdminMock.queueResults([ok(null), ok([friendship('f1', ME, 'gone')]), ok([]), ok([]), ok([])]);
    const { data } = await (await GET(getReq())).json();
    expect(data).toEqual({ friends: [], incoming: [], outgoing: [], challenges: [] });
    expect(supabaseAdminMock.from).toHaveBeenCalledTimes(5);
  });

  it('returns 500 when a query fails', async () => {
    supabaseAdminMock.queueResults([ok(null), fail('db down')]);
    expect((await GET(getReq())).status).toBe(500);
  });
});

describe('POST /api/friends', () => {
  const me = ok({ id: ME, is_guest: false });
  const target = (o: Record<string, any> = {}) => ok({ id: 'bob', is_guest: false, allow_friend_requests: true, ...o });

  it('sends a request', async () => {
    supabaseAdminMock.queueResults([me, target(), ok([]), ok([]), ok({ id: 'new-f' })]);
    const res = await POST(postReq({ username: ' bob ' }));
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ friendshipId: 'new-f', status: 'pending' });
    expect(builders()[1].eq).toHaveBeenCalledWith('username', 'bob');
    expect(builders()[1].eq).toHaveBeenCalledWith('is_active', true);
    expect(builders()[4].insert).toHaveBeenCalledWith({ requester_id: ME, addressee_id: 'bob', status: 'pending' });
  });

  it("accepts instead when they've already asked us", async () => {
    supabaseAdminMock.queueResults([me, target(), ok([]), ok([friendship('f9', 'bob', ME, 'pending')]), ok(null)]);
    const { data } = await (await POST(postReq({ username: 'bob' }))).json();
    expect(data).toEqual({ friendshipId: 'f9', status: 'accepted' });
    expect(builders()[4].update).toHaveBeenCalledWith(expect.objectContaining({ status: 'accepted' }));
    expect(builders()[4].eq).toHaveBeenCalledWith('status', 'pending');
  });

  it('rejects guests, unknown players and yourself', async () => {
    vi.mocked(getAuthUserId).mockResolvedValue(null);
    expect((await POST(postReq({ username: 'bob' }))).status).toBe(401);
    vi.mocked(getAuthUserId).mockResolvedValue(ME);

    supabaseAdminMock.queueResult(ok({ id: ME, is_guest: true }));
    expect((await POST(postReq({ username: 'bob' }))).status).toBe(403);

    supabaseAdminMock.queueResults([me, fail('not found')]);
    expect((await POST(postReq({ username: 'nobody' }))).status).toBe(404);

    supabaseAdminMock.queueResults([me, ok({ id: ME, is_guest: false, allow_friend_requests: true })]);
    expect((await POST(postReq({ username: 'me' }))).status).toBe(400);

    expect((await POST(postReq({ username: '  ' }))).status).toBe(400);
  });

  it('respects allow_friend_requests and guest targets', async () => {
    supabaseAdminMock.queueResults([me, target({ allow_friend_requests: false }), ok([]), ok([])]);
    expect((await POST(postReq({ username: 'bob' }))).status).toBe(403);
    supabaseAdminMock.queueResults([me, target({ is_guest: true }), ok([]), ok([])]);
    expect((await POST(postReq({ username: 'bob' }))).status).toBe(403);
  });

  it('reports existing friendships and requests as conflicts', async () => {
    supabaseAdminMock.queueResults([me, target(), ok([friendship('f1', ME, 'bob')])]);
    expect((await POST(postReq({ username: 'bob' }))).status).toBe(409);

    supabaseAdminMock.queueResults([me, target(), ok([friendship('f1', ME, 'bob', 'pending')])]);
    const res = await POST(postReq({ username: 'bob' }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/already sent/);
  });

  it('turns a unique-pair violation from a simultaneous request into a 409', async () => {
    supabaseAdminMock.queueResults([me, target(), ok([]), ok([]), fail('duplicate key', '23505')]);
    expect((await POST(postReq({ username: 'bob' }))).status).toBe(409);
  });
});
