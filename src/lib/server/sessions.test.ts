import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, fail, ok } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));

const { SESSION_CHECK_CACHE_MS, clearSessionCache, createSession, isSessionActive, revokeSession, revokeUserSessions } =
  await import('./sessions');
const { SESSION_TTL_MS } = await import('@/lib/jwt');

const row = (o: Record<string, any> = {}) => ({
  id: 's1',
  user_id: 'u1',
  is_active: true,
  expires_at: new Date(Date.now() + 60_000).toISOString(),
  ...o,
});
const builders = () => supabaseAdminMock.from.mock.results.map((r) => r.value);

beforeEach(() => {
  supabaseAdminMock.reset();
  supabaseAdminMock.from.mockClear();
  clearSessionCache();
  vi.useRealTimers();
});

describe('createSession', () => {
  it('stores an active session that expires with the token, and returns its id', async () => {
    supabaseAdminMock.queueResult(ok({ id: 'new-session' }));
    const request = new NextRequest('http://localhost/api/auth/login', {
      headers: { 'user-agent': 'Firefox', 'x-forwarded-for': '203.0.113.5, 10.0.0.1' },
    });
    expect(await createSession('u1', request)).toBe('new-session');
    const inserted = builders()[0].insert.mock.calls[0][0];
    expect(inserted).toMatchObject({ user_id: 'u1', is_active: true, ip_address: '203.0.113.5', user_agent: 'Firefox' });
    const ttl = new Date(inserted.expires_at).getTime() - Date.now();
    expect(ttl).toBeGreaterThan(SESSION_TTL_MS - 5_000);
    expect(ttl).toBeLessThanOrEqual(SESSION_TTL_MS);
  });

  it('throws when the session cannot be saved', async () => {
    supabaseAdminMock.queueResult(fail('db down'));
    await expect(createSession('u1', new NextRequest('http://localhost/'))).rejects.toBeTruthy();
  });
});

describe('isSessionActive', () => {
  it('is true for an active, unexpired session of this user', async () => {
    supabaseAdminMock.queueResult(ok([row()]));
    expect(await isSessionActive('s1', 'u1')).toBe(true);
    expect(builders()[0].eq).toHaveBeenCalledWith('id', 's1');
  });

  it("is false for a missing, revoked, expired or someone else's session", async () => {
    for (const result of [[], [row({ is_active: false })], [row({ expires_at: new Date(Date.now() - 1).toISOString() })], [row({ user_id: 'u2' })]]) {
      supabaseAdminMock.queueResult(ok(result));
      expect(await isSessionActive('s1', 'u1')).toBe(false);
    }
  });

  it('throws on a failed lookup (callers fail closed)', async () => {
    supabaseAdminMock.queueResult(fail('db down'));
    await expect(isSessionActive('s1', 'u1')).rejects.toBeTruthy();
  });

  it('trusts a positive check briefly, then asks again', async () => {
    vi.useFakeTimers();
    supabaseAdminMock.queueResult(ok([row()]));
    expect(await isSessionActive('s1', 'u1')).toBe(true);
    expect(await isSessionActive('s1', 'u1')).toBe(true);
    expect(supabaseAdminMock.from).toHaveBeenCalledTimes(1);

    // The cache is per user: another user can't ride on it.
    supabaseAdminMock.queueResult(ok([row()]));
    expect(await isSessionActive('s1', 'u2')).toBe(false);

    vi.advanceTimersByTime(SESSION_CHECK_CACHE_MS + 1);
    supabaseAdminMock.queueResult(ok([row({ is_active: false })]));
    expect(await isSessionActive('s1', 'u1')).toBe(false);
  });
});

describe('revoking', () => {
  it('revokeSession deactivates that session for that user and takes effect at once', async () => {
    supabaseAdminMock.queueResults([ok([row()]), ok(null), ok([row({ is_active: false })])]);
    expect(await isSessionActive('s1', 'u1')).toBe(true);
    await revokeSession('s1', 'u1');
    const update = builders()[1];
    expect(update.update).toHaveBeenCalledWith({ is_active: false });
    expect(update.eq).toHaveBeenCalledWith('id', 's1');
    expect(update.eq).toHaveBeenCalledWith('user_id', 'u1');
    // Not served from the cache any more.
    expect(await isSessionActive('s1', 'u1')).toBe(false);
  });

  it('revokeUserSessions signs out every session, or all but the current one', async () => {
    supabaseAdminMock.queueResults([ok(null), ok(null)]);
    await revokeUserSessions('u1');
    expect(builders()[0].eq).toHaveBeenCalledWith('user_id', 'u1');
    expect(builders()[0].neq).not.toHaveBeenCalled();

    await revokeUserSessions('u1', { except: 'keep-me' });
    expect(builders()[1].neq).toHaveBeenCalledWith('id', 'keep-me');
  });

  it('keeps the excepted session cached and drops the rest', async () => {
    vi.useFakeTimers();
    supabaseAdminMock.queueResults([ok([row({ id: 'keep' })]), ok([row({ id: 'other' })]), ok(null), ok([row({ id: 'other', is_active: false })])]);
    await isSessionActive('keep', 'u1');
    await isSessionActive('other', 'u1');
    await revokeUserSessions('u1', { except: 'keep' });
    expect(await isSessionActive('keep', 'u1')).toBe(true); // from cache, no query
    expect(await isSessionActive('other', 'u1')).toBe(false); // re-checked
    expect(supabaseAdminMock.from).toHaveBeenCalledTimes(4);
  });

  it('surfaces a failed revoke', async () => {
    supabaseAdminMock.queueResult(fail('db down'));
    await expect(revokeSession('s1', 'u1')).rejects.toBeTruthy();
  });
});
