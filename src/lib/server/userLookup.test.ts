import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));

const { findUserByLoginIdentifier, isEmailOrUsernameTaken, isEmailTaken, UserLookupError } = await import('./userLookup');

function builders() {
  return supabaseAdminMock.from.mock.results.map((r) => r.value);
}

describe('findUserByLoginIdentifier', () => {
  beforeEach(() => supabaseAdminMock.reset());

  it('returns the email match without querying usernames', async () => {
    supabaseAdminMock.queueResult(ok([{ id: 'u1' }]));
    expect(await findUserByLoginIdentifier('a@example.com')).toEqual({ id: 'u1' });
    expect(supabaseAdminMock.from).toHaveBeenCalledTimes(1);
    expect(builders()[0].eq).toHaveBeenCalledWith('email', 'a@example.com');
  });

  it('falls back to a username match', async () => {
    supabaseAdminMock.queueResults([ok([]), ok([{ id: 'u2' }])]);
    expect(await findUserByLoginIdentifier('alice')).toEqual({ id: 'u2' });
    expect(builders()[1].eq).toHaveBeenCalledWith('username', 'alice');
  });

  it('returns null when nothing matches', async () => {
    supabaseAdminMock.queueResults([ok([]), ok(null)]);
    expect(await findUserByLoginIdentifier('nobody')).toBeNull();
  });

  it('passes the requested columns through to select', async () => {
    supabaseAdminMock.queueResult(ok([{ id: 'u1' }]));
    await findUserByLoginIdentifier('a@example.com', 'id, username');
    expect(builders()[0].select).toHaveBeenCalledWith('id, username');
  });

  it('throws on a database error instead of reporting "not found"', async () => {
    supabaseAdminMock.queueResult(fail('db down'));
    await expect(findUserByLoginIdentifier('alice')).rejects.toBeInstanceOf(UserLookupError);
  });

  it('passes filter syntax through as a literal value, never via .or()', async () => {
    const injection = 'x,id.neq.0)';
    supabaseAdminMock.queueResults([ok([]), ok([])]);
    await findUserByLoginIdentifier(injection);
    for (const builder of builders()) expect(builder.or).not.toHaveBeenCalled();
    expect(builders()[0].eq).toHaveBeenCalledWith('email', injection);
  });
});

describe('isEmailOrUsernameTaken', () => {
  beforeEach(() => supabaseAdminMock.reset());

  it('is true when the email is taken, without checking the username', async () => {
    supabaseAdminMock.queueResult(ok([{ id: 'u1' }]));
    expect(await isEmailOrUsernameTaken('a@example.com', 'alice')).toBe(true);
    expect(supabaseAdminMock.from).toHaveBeenCalledTimes(1);
  });

  it('is true when only the username is taken', async () => {
    supabaseAdminMock.queueResults([ok([]), ok([{ id: 'u1' }])]);
    expect(await isEmailOrUsernameTaken('a@example.com', 'alice')).toBe(true);
  });

  it('is false when both are free', async () => {
    supabaseAdminMock.queueResults([ok([]), ok([])]);
    expect(await isEmailOrUsernameTaken('a@example.com', 'alice')).toBe(false);
  });

  it('throws on a database error instead of reporting "free"', async () => {
    supabaseAdminMock.queueResult(fail('db down'));
    await expect(isEmailOrUsernameTaken('a@example.com', 'alice')).rejects.toBeInstanceOf(UserLookupError);
  });
});

describe('isEmailTaken', () => {
  beforeEach(() => supabaseAdminMock.reset());

  it('is true when another account has the email', async () => {
    supabaseAdminMock.queueResult(ok([{ id: 'other' }]));
    expect(await isEmailTaken('a@example.com', 'me')).toBe(true);
    expect(builders()[0].eq).toHaveBeenCalledWith('email', 'a@example.com');
  });

  it("ignores the caller's own account", async () => {
    supabaseAdminMock.queueResult(ok([{ id: 'me' }]));
    expect(await isEmailTaken('a@example.com', 'me')).toBe(false);
  });

  it('is false when nobody has it', async () => {
    supabaseAdminMock.queueResult(ok([]));
    expect(await isEmailTaken('a@example.com')).toBe(false);
  });

  it('throws on a database error', async () => {
    supabaseAdminMock.queueResult(fail('db down'));
    await expect(isEmailTaken('a@example.com')).rejects.toBeInstanceOf(UserLookupError);
  });
});
