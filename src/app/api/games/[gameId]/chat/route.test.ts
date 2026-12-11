import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/server/authUser', () => ({ getAuthUserId: vi.fn() }));

const { GET, POST } = await import('./route');
const { getAuthUserId } = await import('@/lib/server/authUser');
const { CHAT_MAX_LENGTH, CHAT_PAGE_LIMIT } = await import('@/lib/gameChat');

let sender = 0;
let currentSender = '';
const game = (o: Record<string, any> = {}) => ok({ id: 'g1', white_player_id: 'w', black_player_id: 'b', status: 'in_progress', moves: [], ...o });
const msg = (id: string, o: Record<string, any> = {}) => ({ id, sender_id: 'w', body: 'hi', created_at: '2026-12-11T12:00:00.000Z', ...o });
const getReq = (query = '') => new NextRequest(`http://localhost/api/games/g1/chat${query}`);
const postReq = (body: unknown) => new NextRequest('http://localhost/api/games/g1/chat', { method: 'POST', body: JSON.stringify(body) });
const params = { params: Promise.resolve({ gameId: 'g1' }) };
const builders = () => supabaseAdminMock.from.mock.results.map((r) => r.value);

beforeEach(() => {
  supabaseAdminMock.reset();
  supabaseAdminMock.from.mockClear();
  vi.mocked(getAuthUserId).mockResolvedValue('w');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('GET /api/games/[gameId]/chat', () => {
  it('returns the messages so far and whether the opponent is a friend', async () => {
    supabaseAdminMock.queueResults([game(), ok([msg('m1')]), ok([{ id: 'f', requester_id: 'w', addressee_id: 'b', status: 'accepted' }])]);
    const res = await GET(getReq(), params);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ messages: [msg('m1')], opponentIsFriend: true });

    const q = builders()[1];
    expect(supabaseAdminMock.from).toHaveBeenNthCalledWith(2, 'game_messages');
    expect(q.eq).toHaveBeenCalledWith('game_id', 'g1');
    expect(q.order).toHaveBeenCalledWith('created_at', { ascending: true });
    expect(q.limit).toHaveBeenCalledWith(CHAT_PAGE_LIMIT);
    expect(q.gt).not.toHaveBeenCalled();
  });

  it('treats a stranger, or a failed friend check, as not a friend', async () => {
    supabaseAdminMock.queueResults([game(), ok([]), ok([]), ok([])]);
    expect((await (await GET(getReq(), params)).json()).data.opponentIsFriend).toBe(false);

    supabaseAdminMock.queueResults([game(), ok([]), fail('db down')]);
    expect((await (await GET(getReq(), params)).json()).data.opponentIsFriend).toBe(false);
  });

  it('polls for newer messages only, without the friend check', async () => {
    const after = '2026-12-11T12:00:00.000Z';
    supabaseAdminMock.queueResults([game(), ok([msg('m2')])]);
    const { data } = await (await GET(getReq(`?after=${after}`), params)).json();
    expect(data).toEqual({ messages: [msg('m2')] });
    expect(builders()[1].gt).toHaveBeenCalledWith('created_at', after);
    expect(supabaseAdminMock.from).toHaveBeenCalledTimes(2);
  });

  it('is for the two players only, and not for bot games', async () => {
    vi.mocked(getAuthUserId).mockResolvedValue('spectator');
    supabaseAdminMock.queueResult(game());
    expect((await GET(getReq(), params)).status).toBe(403);

    vi.mocked(getAuthUserId).mockResolvedValue(null);
    expect((await GET(getReq(), params)).status).toBe(401);

    vi.mocked(getAuthUserId).mockResolvedValue('w');
    supabaseAdminMock.queueResult(game({ black_player_id: null }));
    expect((await GET(getReq(), params)).status).toBe(409);
  });

  it('rejects a bad cursor before touching the database, and reports failures', async () => {
    expect((await GET(getReq('?after=yesterday'), params)).status).toBe(400);
    expect(supabaseAdminMock.from).not.toHaveBeenCalled();

    supabaseAdminMock.queueResults([game(), fail('db down')]);
    expect((await GET(getReq(), params)).status).toBe(500);
  });
});

describe('POST /api/games/[gameId]/chat', () => {
  beforeEach(() => {
    // A fresh sender per test keeps the per-user rate limit out of the way.
    currentSender = `w${++sender}`;
    vi.mocked(getAuthUserId).mockResolvedValue(currentSender);
  });
  const me = () => currentSender;

  it('stores the tidied message and returns it', async () => {
    supabaseAdminMock.queueResults([game({ white_player_id: me() }), ok(msg('m1', { sender_id: me(), body: 'good game' }))]);
    const res = await POST(postReq({ body: '  good   game ' }), params);
    expect(res.status).toBe(200);
    expect((await res.json()).data.message).toMatchObject({ id: 'm1', body: 'good game' });
    expect(builders()[1].insert).toHaveBeenCalledWith({ game_id: 'g1', sender_id: me(), body: 'good game' });
  });

  it('rejects empty, over-long and malformed messages without storing them', async () => {
    for (const body of [{ body: '   ' }, { body: 'a'.repeat(CHAT_MAX_LENGTH + 1) }, { text: 'hi' }, { body: 42 }]) {
      supabaseAdminMock.from.mockClear();
      supabaseAdminMock.queueResult(game({ white_player_id: me() }));
      expect((await POST(postReq(body), params)).status).toBe(400);
      expect(supabaseAdminMock.from).toHaveBeenCalledTimes(1);
    }
  });

  it('rate limits a sender', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) {
      supabaseAdminMock.queueResults([game({ white_player_id: me() }), ok(msg(`m${i}`))]);
      statuses.push((await POST(postReq({ body: 'spam' }), params)).status);
    }
    expect(statuses.slice(0, 20).every((s) => s === 200)).toBe(true);
    expect(statuses[20]).toBe(429);
    supabaseAdminMock.reset();
  });

  it("is for players only, not bot games, and reports a failed insert", async () => {
    supabaseAdminMock.queueResult(game());
    expect((await POST(postReq({ body: 'hi' }), params)).status).toBe(403);

    supabaseAdminMock.queueResult(game({ white_player_id: me(), black_player_id: null }));
    expect((await POST(postReq({ body: 'hi' }), params)).status).toBe(409);

    supabaseAdminMock.queueResults([game({ white_player_id: me() }), fail('db down')]);
    expect((await POST(postReq({ body: 'hi' }), params)).status).toBe(500);
  });
});
