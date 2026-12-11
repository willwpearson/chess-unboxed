import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/server/authUser', () => ({ getAuthUserId: vi.fn(() => null) }));

const { GET, GAME_HISTORY_PAGE_SIZE } = await import('./route');
const { getAuthUserId } = await import('@/lib/server/authUser');

const ME = 'user-me';
const request = (query = '') => new NextRequest(`http://localhost/api/users/profile/alice/games${query}`);
const params = (username = 'alice') => ({ params: Promise.resolve({ username }) });
const builders = () => supabaseAdminMock.from.mock.results.map((r) => r.value);

function game(i: number, o: Record<string, any> = {}) {
  return {
    id: `g${i}`,
    created_at: `2026-12-${String(10 - (i % 9)).padStart(2, '0')}T00:00:00.000Z`,
    ended_at: null,
    mode: 'ranked',
    status: 'completed',
    white_player_id: ME,
    black_player_id: 'opp',
    winner_id: ME,
    moves: [{ from: 'e2', to: 'e4' }, { from: 'e7', to: 'e5' }],
    time_control: 'blitz',
    initial_time_sec: 300,
    increment_sec: 3,
    rating_change_white: 8,
    rating_change_black: -8,
    ...o,
  };
}

const owner = (o: Record<string, any> = {}) => ok({ id: ME, profile_visibility: 'public', ...o });
const names = ok([{ id: 'opp', username: 'bob', display_name: 'Bob' }]);

describe('GET /api/users/profile/[username]/games', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    supabaseAdminMock.from.mockClear();
    vi.mocked(getAuthUserId).mockResolvedValue(null);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it("returns the player's finished games from their point of view", async () => {
    supabaseAdminMock.queueResults([
      owner(),
      ok([game(1), game(2, { white_player_id: 'opp', black_player_id: ME, winner_id: null })]),
      names,
    ]);
    const res = await GET(request(), params());
    expect(res.status).toBe(200);
    const { data } = await res.json();

    expect(data.nextCursor).toBeNull();
    expect(data.games[0]).toMatchObject({
      id: 'g1',
      color: 'white',
      outcome: 'win',
      rating_change: 8,
      move_count: 2,
      opponent: { username: 'bob', display_name: 'Bob' },
    });
    expect(data.games[1]).toMatchObject({ color: 'black', outcome: 'draw', rating_change: -8 });
    expect(data.games[0]).not.toHaveProperty('moves');

    const query = builders()[1];
    expect(query.or).toHaveBeenCalledWith(`white_player_id.eq.${ME},black_player_id.eq.${ME}`);
    expect(query.in).toHaveBeenCalledWith('status', ['completed', 'abandoned']);
    expect(query.order).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(query.limit).toHaveBeenCalledWith(GAME_HISTORY_PAGE_SIZE + 1);
    expect(query.lt).not.toHaveBeenCalled();
  });

  it('pages with a created_at cursor', async () => {
    const rows = Array.from({ length: GAME_HISTORY_PAGE_SIZE + 1 }, (_, i) => game(i));
    supabaseAdminMock.queueResults([owner(), ok(rows), names]);
    const cursor = '2026-12-05T00:00:00.000Z';
    const { data } = await (await GET(request(`?before=${cursor}`), params())).json();

    expect(builders()[1].lt).toHaveBeenCalledWith('created_at', cursor);
    expect(data.games).toHaveLength(GAME_HISTORY_PAGE_SIZE);
    expect(data.nextCursor).toBe(rows[GAME_HISTORY_PAGE_SIZE - 1].created_at);
  });

  it('shows bot games with no opponent', async () => {
    supabaseAdminMock.queueResults([owner(), ok([game(1, { mode: 'bot', black_player_id: null })])]);
    const { data } = await (await GET(request(), params())).json();
    expect(data.games[0].opponent).toBeNull();
  });

  it("hides a private profile's games from everyone but the owner", async () => {
    supabaseAdminMock.queueResult(owner({ profile_visibility: 'private' }));
    const { data } = await (await GET(request(), params())).json();
    expect(data).toEqual({ games: [], nextCursor: null, hidden: true });
    expect(supabaseAdminMock.from).toHaveBeenCalledTimes(1);

    vi.mocked(getAuthUserId).mockResolvedValue(ME);
    supabaseAdminMock.queueResults([owner({ profile_visibility: 'private' }), ok([]), ok([])]);
    const own = await (await GET(request(), params())).json();
    expect(own.data.hidden).toBe(false);
  });

  it('accepts any username signup allows, passing it only to .eq()', async () => {
    supabaseAdminMock.queueResults([owner(), ok([])]);
    const res = await GET(request(), params('john.doe'));
    expect(res.status).toBe(200);
    expect(builders()[0].eq).toHaveBeenCalledWith('username', 'john.doe');
    expect(builders()[0].or).not.toHaveBeenCalled();

    supabaseAdminMock.from.mockClear();
    supabaseAdminMock.queueResult(fail('not found'));
    expect((await GET(request(), params('odd name,or(x)'))).status).toBe(404);
    expect(builders()[0].eq).toHaveBeenCalledWith('username', 'odd name,or(x)');
  });

  it('validates the username and cursor before querying', async () => {
    expect((await GET(request(), params('x'.repeat(101)))).status).toBe(400);
    expect((await GET(request('?before=yesterday'), params())).status).toBe(400);
    expect(supabaseAdminMock.from).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown user and 500 when the games query fails', async () => {
    supabaseAdminMock.queueResult(fail('not found'));
    expect((await GET(request(), params())).status).toBe(404);

    supabaseAdminMock.queueResults([owner(), fail('db down')]);
    expect((await GET(request(), params())).status).toBe(500);
  });
});
