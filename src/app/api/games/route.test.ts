import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));

const { GET } = await import('./route');

const GAME_ID = '11111111-1111-4111-8111-111111111111';
const PLAYER_ID = '22222222-2222-4222-8222-222222222222';

function gamesRequest(query: string) {
  return new NextRequest(`http://localhost/api/games${query}`);
}

function builders() {
  return supabaseAdminMock.from.mock.results.map((r) => r.value);
}

describe('GET /api/games', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('requires exactly one of id or player', async () => {
    expect((await GET(gamesRequest(''))).status).toBe(400);
    expect((await GET(gamesRequest(`?id=${GAME_ID}&player=${PLAYER_ID}`))).status).toBe(400);
    expect(supabaseAdminMock.from).not.toHaveBeenCalled();
  });

  it('rejects a non-UUID game id', async () => {
    const res = await GET(gamesRequest('?id=not-a-uuid'));
    expect(res.status).toBe(400);
    expect(supabaseAdminMock.from).not.toHaveBeenCalled();
  });

  it('rejects a player value carrying PostgREST filter syntax before any query runs', async () => {
    const injection = encodeURIComponent(`${PLAYER_ID},status.eq.in_progress`);
    const res = await GET(gamesRequest(`?player=${injection}`));
    expect(res.status).toBe(400);
    expect(supabaseAdminMock.from).not.toHaveBeenCalled();
  });

  it('returns one game by id with an explicit column list', async () => {
    supabaseAdminMock.queueResult(ok({ id: GAME_ID, status: 'in_progress' }));
    const res = await GET(gamesRequest(`?id=${GAME_ID}`));
    expect(res.status).toBe(200);
    expect((await res.json()).game.id).toBe(GAME_ID);

    const columns: string = builders()[0].select.mock.calls[0][0];
    expect(columns).not.toBe('*');
    expect(columns).toContain('moves');
    expect(columns).toContain('white_player_id');
    expect(columns).not.toContain('last_seen_at');
    expect(columns).not.toContain('lobby_id');
    expect(builders()[0].eq).toHaveBeenCalledWith('id', GAME_ID);
  });

  it("includes both players' public names", async () => {
    supabaseAdminMock.queueResults([
      ok({ id: GAME_ID, white_player_id: 'w', black_player_id: 'b' }),
      ok([
        { id: 'w', username: 'alice', display_name: 'Alice' },
        { id: 'b', username: 'bob', display_name: null },
      ]),
    ]);
    const body = await (await GET(gamesRequest(`?id=${GAME_ID}`))).json();
    expect(body.players).toEqual({
      w: { id: 'w', username: 'alice', display_name: 'Alice' },
      b: { id: 'b', username: 'bob', display_name: 'bob' },
    });
    expect(builders()[1].select).toHaveBeenCalledWith('id, username, display_name');
  });

  it('still returns the game when the name lookup fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    supabaseAdminMock.queueResults([ok({ id: GAME_ID, white_player_id: 'w', black_player_id: 'b' }), fail('db down')]);
    const res = await GET(gamesRequest(`?id=${GAME_ID}`));
    expect(res.status).toBe(200);
    expect((await res.json()).players).toEqual({});
  });

  it('returns 404 for an unknown game', async () => {
    supabaseAdminMock.queueResult(fail('not found'));
    expect((await GET(gamesRequest(`?id=${GAME_ID}`))).status).toBe(404);
  });

  it("lists a player's games newest first, capped", async () => {
    supabaseAdminMock.queueResult(ok([{ id: GAME_ID }]));
    const res = await GET(gamesRequest(`?player=${PLAYER_ID}`));
    expect(res.status).toBe(200);
    expect((await res.json()).games).toHaveLength(1);

    const builder = builders()[0];
    expect(builder.or).toHaveBeenCalledWith(`white_player_id.eq.${PLAYER_ID},black_player_id.eq.${PLAYER_ID}`);
    expect(builder.order).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(builder.limit).toHaveBeenCalledWith(50);
  });

  it('returns 500 when the player listing query fails', async () => {
    supabaseAdminMock.queueResult(fail('db down'));
    expect((await GET(gamesRequest(`?player=${PLAYER_ID}`))).status).toBe(500);
  });
});
