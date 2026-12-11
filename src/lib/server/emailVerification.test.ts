import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/email', () => ({ sendVerificationEmail: vi.fn(async () => {}) }));

const { sendVerificationLink, redeemVerificationToken, VERIFICATION_TOKEN_TTL_MS } = await import('./emailVerification');
const { sendVerificationEmail } = await import('@/lib/email');
const { hashAuthToken } = await import('./authTokens');

const user = { id: 'user-1', email: 'alice@example.com' };
const RAW = 'a'.repeat(64);
const builders = () => supabaseAdminMock.from.mock.results.map((r) => r.value);

describe('sendVerificationLink', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    vi.mocked(sendVerificationEmail).mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('stores only the hash and emails the raw token in the link', async () => {
    supabaseAdminMock.queueResult(ok(null));
    expect(await sendVerificationLink(user)).toBe(true);

    const row = builders()[0].insert.mock.calls[0][0];
    const [to, url] = vi.mocked(sendVerificationEmail).mock.calls[0];
    const raw = new URL(url).searchParams.get('token')!;
    expect(to).toBe(user.email);
    expect(new URL(url).pathname).toBe('/verify-email');
    expect(row.user_id).toBe(user.id);
    expect(row.token_hash).toBe(hashAuthToken(raw));
    expect(JSON.stringify(row)).not.toContain(raw);

    const ttl = new Date(row.expires_at).getTime() - Date.now();
    expect(ttl).toBeGreaterThan(VERIFICATION_TOKEN_TTL_MS - 5000);
    expect(ttl).toBeLessThanOrEqual(VERIFICATION_TOKEN_TTL_MS);
  });

  it('returns false without emailing when the token cannot be stored', async () => {
    supabaseAdminMock.queueResult(fail('db down'));
    expect(await sendVerificationLink(user)).toBe(false);
    expect(sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('returns false when the email fails to send', async () => {
    supabaseAdminMock.queueResult(ok(null));
    vi.mocked(sendVerificationEmail).mockRejectedValueOnce(new Error('resend down'));
    expect(await sendVerificationLink(user)).toBe(false);
  });
});

describe('redeemVerificationToken', () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  const tokenRow = { id: 'tok-1', user_id: 'user-1', used_at: null, expires_at: future };

  beforeEach(() => {
    supabaseAdminMock.reset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('claims the token once, then verifies the active user', async () => {
    supabaseAdminMock.queueResults([ok(tokenRow), ok([{ id: 'tok-1' }]), ok(null)]);
    expect(await redeemVerificationToken(RAW)).toEqual({ ok: true, userId: 'user-1' });

    const [lookup, claim, verify] = builders();
    expect(lookup.eq).toHaveBeenCalledWith('token_hash', hashAuthToken(RAW));
    expect(claim.is).toHaveBeenCalledWith('used_at', null);
    expect(verify.update).toHaveBeenCalledWith({ is_verified: true });
    expect(verify.eq).toHaveBeenCalledWith('id', 'user-1');
    expect(verify.eq).toHaveBeenCalledWith('is_active', true);
  });

  it('rejects unknown, used and expired tokens without touching the user', async () => {
    for (const result of [
      fail('not found'),
      ok({ ...tokenRow, used_at: new Date().toISOString() }),
      ok({ ...tokenRow, expires_at: new Date(Date.now() - 1000).toISOString() }),
    ]) {
      supabaseAdminMock.reset();
      supabaseAdminMock.from.mockClear();
      supabaseAdminMock.queueResult(result);
      expect(await redeemVerificationToken(RAW)).toEqual({ ok: false, reason: 'invalid' });
      expect(supabaseAdminMock.from).toHaveBeenCalledTimes(1);
    }
  });

  it('rejects a token another request claimed first', async () => {
    supabaseAdminMock.queueResults([ok(tokenRow), ok([])]);
    expect(await redeemVerificationToken(RAW)).toEqual({ ok: false, reason: 'invalid' });
    expect(supabaseAdminMock.from).toHaveBeenCalledTimes(2);
  });

  it('reports database errors as errors', async () => {
    supabaseAdminMock.queueResults([ok(tokenRow), fail('db down')]);
    expect(await redeemVerificationToken(RAW)).toEqual({ ok: false, reason: 'error' });

    supabaseAdminMock.reset();
    supabaseAdminMock.queueResults([ok(tokenRow), ok([{ id: 'tok-1' }]), fail('db down')]);
    expect(await redeemVerificationToken(RAW)).toEqual({ ok: false, reason: 'error' });
  });
});
