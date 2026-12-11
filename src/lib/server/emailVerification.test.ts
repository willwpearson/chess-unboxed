import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/email', () => ({
  sendVerificationEmail: vi.fn(async () => {}),
  sendEmailChangeConfirmation: vi.fn(async () => {}),
  sendEmailChangedNotice: vi.fn(async () => {}),
}));
vi.mock('@/lib/server/userLookup', () => ({ isEmailTaken: vi.fn(async () => false) }));

const { sendVerificationLink, sendEmailChangeLink, redeemVerificationToken, VERIFICATION_TOKEN_TTL_MS } = await import(
  './emailVerification'
);
const { sendVerificationEmail, sendEmailChangeConfirmation, sendEmailChangedNotice } = await import('@/lib/email');
const { isEmailTaken } = await import('@/lib/server/userLookup');
const { hashAuthToken } = await import('./authTokens');

const user = { id: 'user-1', email: 'alice@example.com' };
const RAW = 'a'.repeat(64);
const builders = () => supabaseAdminMock.from.mock.results.map((r) => r.value);

beforeEach(() => {
  supabaseAdminMock.reset();
  supabaseAdminMock.from.mockClear();
  vi.mocked(sendVerificationEmail).mockReset();
  vi.mocked(sendEmailChangeConfirmation).mockReset();
  vi.mocked(sendEmailChangedNotice).mockReset();
  vi.mocked(isEmailTaken).mockReset().mockResolvedValue(false);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('sendVerificationLink', () => {
  it('stores only the hash, bound to the address, and emails the raw token in the link', async () => {
    supabaseAdminMock.queueResult(ok(null));
    expect(await sendVerificationLink(user)).toBe(true);

    const row = builders()[0].insert.mock.calls[0][0];
    const [to, url] = vi.mocked(sendVerificationEmail).mock.calls[0];
    const raw = new URL(url).searchParams.get('token')!;
    expect(to).toBe(user.email);
    expect(new URL(url).pathname).toBe('/verify-email');
    expect(row).toMatchObject({ user_id: user.id, purpose: 'verify', email: user.email, token_hash: hashAuthToken(raw) });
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

describe('sendEmailChangeLink', () => {
  it('sends a change_email link to the new address only', async () => {
    supabaseAdminMock.queueResult(ok(null));
    expect(await sendEmailChangeLink('user-1', 'new@example.com')).toBe(true);

    expect(builders()[0].insert.mock.calls[0][0]).toMatchObject({ purpose: 'change_email', email: 'new@example.com' });
    expect(vi.mocked(sendEmailChangeConfirmation).mock.calls[0][0]).toBe('new@example.com');
    expect(sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('returns false when storing or sending fails', async () => {
    supabaseAdminMock.queueResult(fail('db down'));
    expect(await sendEmailChangeLink('user-1', 'new@example.com')).toBe(false);

    supabaseAdminMock.queueResult(ok(null));
    vi.mocked(sendEmailChangeConfirmation).mockRejectedValueOnce(new Error('resend down'));
    expect(await sendEmailChangeLink('user-1', 'new@example.com')).toBe(false);
  });
});

describe('redeemVerificationToken: verify', () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  const tokenRow = { id: 'tok-1', user_id: 'user-1', used_at: null, expires_at: future, purpose: 'verify', email: user.email };

  it('claims the token once, then verifies the account while it still has that email', async () => {
    supabaseAdminMock.queueResults([ok(tokenRow), ok([{ id: 'tok-1' }]), ok([{ id: 'user-1' }])]);
    expect(await redeemVerificationToken(RAW)).toEqual({ ok: true, userId: 'user-1', purpose: 'verify' });

    const [lookup, claim, verify] = builders();
    expect(lookup.eq).toHaveBeenCalledWith('token_hash', hashAuthToken(RAW));
    expect(claim.is).toHaveBeenCalledWith('used_at', null);
    expect(verify.update).toHaveBeenCalledWith({ is_verified: true });
    expect(verify.eq).toHaveBeenCalledWith('id', 'user-1');
    expect(verify.eq).toHaveBeenCalledWith('email', user.email);
    expect(verify.eq).toHaveBeenCalledWith('is_active', true);
  });

  it("is invalid once the account's email has changed since the link was sent", async () => {
    supabaseAdminMock.queueResults([ok(tokenRow), ok([{ id: 'tok-1' }]), ok([])]);
    expect(await redeemVerificationToken(RAW)).toEqual({ ok: false, reason: 'invalid' });
  });

  it('rejects unknown, used, expired and address-less tokens without touching the user', async () => {
    for (const result of [
      fail('not found'),
      ok({ ...tokenRow, used_at: new Date().toISOString() }),
      ok({ ...tokenRow, expires_at: new Date(Date.now() - 1000).toISOString() }),
      ok({ ...tokenRow, email: null }),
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

describe('redeemVerificationToken: change_email', () => {
  const future = new Date(Date.now() + 60_000).toISOString();
  const tokenRow = {
    id: 'tok-2',
    user_id: 'user-1',
    used_at: null,
    expires_at: future,
    purpose: 'change_email',
    email: 'new@example.com',
  };
  const account = ok({ id: 'user-1', email: 'alice@example.com', is_active: true });

  it('swaps in the new address as verified, cancels other links and tells the old address', async () => {
    supabaseAdminMock.queueResults([ok(tokenRow), account, ok([{ id: 'tok-2' }]), ok(null), ok(null)]);
    expect(await redeemVerificationToken(RAW)).toEqual({ ok: true, userId: 'user-1', purpose: 'change_email' });

    const [, , , swap, cancel] = builders();
    expect(isEmailTaken).toHaveBeenCalledWith('new@example.com', 'user-1');
    expect(swap.update).toHaveBeenCalledWith(expect.objectContaining({ email: 'new@example.com', is_verified: true }));
    expect(swap.eq).toHaveBeenCalledWith('id', 'user-1');
    expect(cancel.update).toHaveBeenCalledWith({ used_at: expect.any(String) });
    expect(cancel.eq).toHaveBeenCalledWith('user_id', 'user-1');
    expect(cancel.is).toHaveBeenCalledWith('used_at', null);
    expect(sendEmailChangedNotice).toHaveBeenCalledWith(
      'alice@example.com',
      'new@example.com',
      expect.stringContaining('/forgot-password')
    );
  });

  it('refuses, without using up the link, when another account took the address meanwhile', async () => {
    vi.mocked(isEmailTaken).mockResolvedValue(true);
    supabaseAdminMock.queueResults([ok(tokenRow), account]);
    expect(await redeemVerificationToken(RAW)).toEqual({ ok: false, reason: 'email-taken' });
    expect(supabaseAdminMock.from).toHaveBeenCalledTimes(2);
  });

  it('is invalid for a deactivated account', async () => {
    supabaseAdminMock.queueResults([ok(tokenRow), ok({ id: 'user-1', email: 'alice@example.com', is_active: false })]);
    expect(await redeemVerificationToken(RAW)).toEqual({ ok: false, reason: 'invalid' });
  });

  it('still succeeds when the notice to the old address fails', async () => {
    vi.mocked(sendEmailChangedNotice).mockRejectedValueOnce(new Error('resend down'));
    supabaseAdminMock.queueResults([ok(tokenRow), account, ok([{ id: 'tok-2' }]), ok(null), ok(null)]);
    expect((await redeemVerificationToken(RAW)).ok).toBe(true);
  });

  it('reports a failed swap or availability check as an error', async () => {
    supabaseAdminMock.queueResults([ok(tokenRow), account, ok([{ id: 'tok-2' }]), fail('db down')]);
    expect(await redeemVerificationToken(RAW)).toEqual({ ok: false, reason: 'error' });

    supabaseAdminMock.reset();
    vi.mocked(isEmailTaken).mockRejectedValueOnce(new Error('lookup failed'));
    supabaseAdminMock.queueResults([ok(tokenRow), account]);
    expect(await redeemVerificationToken(RAW)).toEqual({ ok: false, reason: 'error' });
  });
});
