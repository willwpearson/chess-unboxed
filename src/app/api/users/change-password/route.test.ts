import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));

vi.mock('@/lib/rateLimit', () => ({
  rateLimit: vi.fn(() => ({ allowed: true })),
  getClientIp: vi.fn(() => 'test-ip'),
}));

vi.mock('@/lib/server/authUser', () => ({
  getAuthSession: vi.fn(),
}));

const { POST } = await import('./route');
const { rateLimit } = await import('@/lib/rateLimit');
const { getAuthSession } = await import('@/lib/server/authUser');

// Low cost so the suite stays fast; the route's own cost is asserted below.
const CURRENT_HASH = await bcrypt.hash('oldpassword', 4);

function changePasswordRequest(body: unknown) {
  return new NextRequest('http://localhost/api/users/change-password', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function userRow(overrides: Record<string, any> = {}) {
  return { id: 'user-1', password_hash: CURRENT_HASH, is_active: true, is_guest: false, ...overrides };
}

const validBody = { currentPassword: 'oldpassword', newPassword: 'newpassword' };

describe('POST /api/users/change-password', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    vi.mocked(rateLimit).mockReturnValue({ allowed: true });
    vi.mocked(getAuthSession).mockResolvedValue({ userId: 'user-1', sessionId: 'this-session' });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('returns 401 without a valid session', async () => {
    vi.mocked(getAuthSession).mockResolvedValue(null);
    const res = await POST(changePasswordRequest(validBody));
    expect(res.status).toBe(401);
  });

  it('rate limits per user, before checking the password', async () => {
    vi.mocked(rateLimit).mockReturnValue({ allowed: false, retryAfterSeconds: 30 });
    const res = await POST(changePasswordRequest(validBody));
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('30');
    expect(vi.mocked(rateLimit).mock.calls[0][0]).toBe('change-password:user-1');
    expect(supabaseAdminMock.from).not.toHaveBeenCalled();
  });

  it('rejects a malformed JSON body', async () => {
    const res = await POST(changePasswordRequest('{not json'));
    expect(res.status).toBe(400);
  });

  it('requires the current password', async () => {
    const res = await POST(changePasswordRequest({ newPassword: 'newpassword' }));
    expect(res.status).toBe(400);
  });

  it('applies the same minimum length as register', async () => {
    const res = await POST(changePasswordRequest({ currentPassword: 'oldpassword', newPassword: 'short' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/at least 6/);
  });

  it('accepts a 6-character password (register allows it, so change-password must too)', async () => {
    supabaseAdminMock.queueResults([ok(userRow()), ok(null)]);
    const res = await POST(changePasswordRequest({ currentPassword: 'oldpassword', newPassword: 'sixsix' }));
    expect(res.status).toBe(200);
  });

  it('rejects a new password identical to the current one', async () => {
    const res = await POST(changePasswordRequest({ currentPassword: 'samepass', newPassword: 'samepass' }));
    expect(res.status).toBe(400);
  });

  it('returns 401 when the user no longer exists or is inactive', async () => {
    supabaseAdminMock.queueResult(fail('not found'));
    expect((await POST(changePasswordRequest(validBody))).status).toBe(401);

    supabaseAdminMock.queueResult(ok(userRow({ is_active: false })));
    expect((await POST(changePasswordRequest(validBody))).status).toBe(401);
  });

  it('refuses guest accounts', async () => {
    supabaseAdminMock.queueResult(ok(userRow({ is_guest: true, password_hash: null })));
    const res = await POST(changePasswordRequest(validBody));
    expect(res.status).toBe(400);
  });

  it('rejects an incorrect current password without updating anything', async () => {
    supabaseAdminMock.queueResult(ok(userRow()));
    const res = await POST(changePasswordRequest({ currentPassword: 'wrongpassword', newPassword: 'newpassword' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/incorrect/i);
    expect(supabaseAdminMock.from).toHaveBeenCalledTimes(1);
  });

  it('stores a bcryptjs cost-12 hash of the new password on success', async () => {
    supabaseAdminMock.queueResults([ok(userRow()), ok(null), ok(null)]);
    const res = await POST(changePasswordRequest(validBody));
    expect(res.status).toBe(200);
    expect((await res.json()).success).toBe(true);

    const updateBuilder = supabaseAdminMock.from.mock.results[1].value;
    const { password_hash } = updateBuilder.update.mock.calls[0][0];
    expect(bcrypt.getRounds(password_hash)).toBe(12);
    expect(await bcrypt.compare('newpassword', password_hash)).toBe(true);
  });

  it('signs out every other session and keeps this one', async () => {
    supabaseAdminMock.from.mockClear();
    supabaseAdminMock.queueResults([ok(userRow()), ok(null), ok(null)]);
    expect((await POST(changePasswordRequest(validBody))).status).toBe(200);

    expect(supabaseAdminMock.from).toHaveBeenNthCalledWith(3, 'user_sessions');
    const revoke = supabaseAdminMock.from.mock.results[2].value;
    expect(revoke.update).toHaveBeenCalledWith({ is_active: false });
    expect(revoke.eq).toHaveBeenCalledWith('user_id', 'user-1');
    expect(revoke.neq).toHaveBeenCalledWith('id', 'this-session');
  });

  it('still reports success if revoking other sessions fails (the password has changed)', async () => {
    supabaseAdminMock.queueResults([ok(userRow()), ok(null), fail('db down')]);
    expect((await POST(changePasswordRequest(validBody))).status).toBe(200);
  });

  it('does not touch sessions when the password is wrong', async () => {
    supabaseAdminMock.from.mockClear();
    supabaseAdminMock.queueResult(ok(userRow()));
    await POST(changePasswordRequest({ ...validBody, currentPassword: 'wrong' }));
    expect(supabaseAdminMock.from).not.toHaveBeenCalledWith('user_sessions');
  });

  it('returns 500 when the update fails', async () => {
    supabaseAdminMock.queueResults([ok(userRow()), fail('db down')]);
    const res = await POST(changePasswordRequest(validBody));
    expect(res.status).toBe(500);
  });
});
