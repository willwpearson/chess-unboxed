import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseAdminMock, fail, ok } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
const bucket = { list: vi.fn(), remove: vi.fn() };
(supabaseAdminMock as any).storage = { from: vi.fn(() => bucket) };
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
const applyRankedResultMock = vi.fn().mockResolvedValue(undefined);
vi.mock('@/lib/server/applyGameResult', () => ({ applyRankedResult: applyRankedResultMock }));

const { anonymiseAccount, anonymisedUserFields, deletedUsername, DELETED_DISPLAY_NAME } = await import('./accountDeletion');

const USER = '0f8a1b2c-3d4e-5f60-7182-93a4b5c6d7e8';
const calls = () =>
  (supabaseAdminMock.from.mock.calls as unknown as string[][]).map(([table], i) => ({ table, builder: supabaseAdminMock.from.mock.results[i].value }));

/** Results for a run with the given active games, in query order. */
function queueRun({ asWhite = [] as any[], asBlack = [] as any[] } = {}) {
  supabaseAdminMock.queueResult(ok(asWhite));
  asWhite.forEach(() => supabaseAdminMock.queueResult(ok([{ id: 'x' }])));
  supabaseAdminMock.queueResult(ok(asBlack));
  asBlack.forEach(() => supabaseAdminMock.queueResult(ok([{ id: 'x' }])));
  // queue, own lobbies, challenges, 9 deletes, user update
  for (let i = 0; i < 13; i++) supabaseAdminMock.queueResult(ok(null));
}

beforeEach(() => {
  supabaseAdminMock.reset();
  supabaseAdminMock.from.mockClear();
  applyRankedResultMock.mockClear();
  bucket.list.mockReset().mockResolvedValue({ data: [], error: null });
  bucket.remove.mockReset().mockResolvedValue({ data: [], error: null });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('anonymisedUserFields', () => {
  it('wipes everything personal, frees the username and blocks sign-in', () => {
    const fields = anonymisedUserFields(USER, new Date('2026-12-11T00:00:00Z'));
    expect(fields).toMatchObject({
      email: null,
      password_hash: null,
      bio: null,
      avatar_url: null,
      birth_date: null,
      display_name: DELETED_DISPLAY_NAME,
      username: 'deleted_0f8a1b2c3d4e',
      is_active: false,
      profile_visibility: 'private',
      show_online_status: false,
      allow_friend_requests: false,
    });
    expect(deletedUsername(USER)).toBe(fields.username);
  });
});

describe('anonymiseAccount', () => {
  it('forfeits games in progress to the opponent, with ratings', async () => {
    const asWhite = [{ id: 'g1', white_player_id: USER, black_player_id: 'opp1', mode: 'ranked' }];
    const asBlack = [{ id: 'g2', white_player_id: 'opp2', black_player_id: USER, mode: 'casual' }];
    queueRun({ asWhite, asBlack });
    await anonymiseAccount(USER);

    const forfeits = calls().filter(({ builder }) => builder.update.mock.calls[0]?.[0]?.winner_id);
    expect(forfeits.map(({ builder }) => builder.update.mock.calls[0][0].winner_id)).toEqual(['opp1', 'opp2']);
    // Guarded so a game that just ended isn't overwritten.
    expect(forfeits[0].builder.eq).toHaveBeenCalledWith('status', 'in_progress');
    expect(applyRankedResultMock).toHaveBeenCalledWith(asWhite[0], 'opp1');
    expect(applyRankedResultMock).toHaveBeenCalledWith(asBlack[0], 'opp2');
  });

  it('skips the rating update for a game that ended before it could be forfeited', async () => {
    supabaseAdminMock.queueResults([ok([{ id: 'g1', white_player_id: USER, black_player_id: 'opp' }]), ok([]), ok([])]);
    for (let i = 0; i < 13; i++) supabaseAdminMock.queueResult(ok(null));
    await anonymiseAccount(USER);
    expect(applyRankedResultMock).not.toHaveBeenCalled();
  });

  it('cancels searches and lobbies, deletes personal data, and anonymises the user last', async () => {
    queueRun();
    await anonymiseAccount(USER);
    const tables = calls().map(({ table }) => table);
    expect(tables).toEqual([
      'games', 'games',
      'matchmaking_queue', 'lobbies', 'lobbies',
      'user_sessions', 'password_reset_tokens', 'email_verification_tokens',
      'friendships', 'friendships', 'game_messages',
      'user_ratings', 'user_puzzle_ratings', 'puzzle_attempts',
      'users',
    ]);

    const deletes = calls().filter(({ builder }) => builder.delete.mock.calls.length);
    expect(deletes).toHaveLength(9);
    deletes.forEach(({ builder }) => expect(builder.eq.mock.calls[0][1]).toBe(USER));

    const challenges = calls()[4].builder;
    expect(challenges.update.mock.calls[0][0].status).toBe('declined');
    expect(challenges.eq).toHaveBeenCalledWith('invited_user_id', USER);

    const userUpdate = calls().at(-1)!.builder;
    expect(userUpdate.update.mock.calls[0][0]).toMatchObject({ email: null, is_active: false });
    expect(userUpdate.eq).toHaveBeenCalledWith('id', USER);
    // Games themselves are kept for opponents' history.
    expect(calls().some(({ table, builder }) => table === 'games' && builder.delete.mock.calls.length)).toBe(false);
  });

  it("removes only this user's avatar files, and shrugs off storage errors", async () => {
    bucket.list.mockResolvedValue({ data: [{ name: `${USER}_1.png` }, { name: `${USER}_2.webp` }, { name: `other-${USER}_3.png` }], error: null });
    queueRun();
    await anonymiseAccount(USER);
    expect(bucket.remove).toHaveBeenCalledWith([`${USER}_1.png`, `${USER}_2.webp`]);

    bucket.list.mockResolvedValue({ data: null, error: { message: 'storage down' } });
    queueRun();
    await expect(anonymiseAccount(USER)).resolves.toBeUndefined();
  });

  it('stops before anonymising the user if a step fails, so it can be retried', async () => {
    supabaseAdminMock.queueResults([ok([]), ok([]), ok(null), ok(null), ok(null), fail('db down')]);
    await expect(anonymiseAccount(USER)).rejects.toThrow(/user_sessions/);
    expect(calls().map(({ table }) => table)).not.toContain('users');
  });
});
