import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/server/authUser', () => ({ getAuthUserId: vi.fn(() => 'user-1') }));
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(() => ({ allowed: true })) }));
vi.mock('@/lib/server/userLookup', () => ({ isEmailTaken: vi.fn(async () => false) }));
vi.mock('@/lib/server/emailVerification', () => ({ sendEmailChangeLink: vi.fn(async () => true) }));

const { POST } = await import('./route');
const { getAuthUserId } = await import('@/lib/server/authUser');
const { rateLimit } = await import('@/lib/rateLimit');
const { isEmailTaken } = await import('@/lib/server/userLookup');
const { sendEmailChangeLink } = await import('@/lib/server/emailVerification');

const PASSWORD = 'hunter22';
const passwordHash = await bcrypt.hash(PASSWORD, 4);

const request = (body: unknown) =>
  new NextRequest('http://localhost/api/users/change-email', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const valid = { newEmail: 'new@example.com', currentPassword: PASSWORD };
const account = (o: Record<string, any> = {}) =>
  ok({ id: 'user-1', email: 'alice@example.com', password_hash: passwordHash, is_active: true, is_guest: false, ...o });

describe('POST /api/users/change-email', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    vi.mocked(getAuthUserId).mockResolvedValue('user-1');
    vi.mocked(rateLimit).mockReturnValue({ allowed: true } as any);
    vi.mocked(isEmailTaken).mockReset().mockResolvedValue(false);
    vi.mocked(sendEmailChangeLink).mockReset().mockResolvedValue(true);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('sends a confirmation link to the new address without changing the account', async () => {
    supabaseAdminMock.queueResult(account());
    const res = await POST(request({ ...valid, newEmail: '  new@example.com ' }));
    expect(res.status).toBe(200);
    expect((await res.json()).data.pendingEmail).toBe('new@example.com');
    expect(sendEmailChangeLink).toHaveBeenCalledWith('user-1', 'new@example.com');
    expect(supabaseAdminMock.from).toHaveBeenCalledTimes(1);
    expect(builders()[0].update).not.toHaveBeenCalled();
  });

  it('requires a session and is rate limited per account', async () => {
    vi.mocked(getAuthUserId).mockResolvedValue(null);
    expect((await POST(request(valid))).status).toBe(401);

    vi.mocked(getAuthUserId).mockResolvedValue('user-1');
    vi.mocked(rateLimit).mockReturnValue({ allowed: false, retryAfterSeconds: 60 } as any);
    expect((await POST(request(valid))).status).toBe(429);
    expect(rateLimit).toHaveBeenCalledWith('change-email:user-1', 5, expect.any(Number));
    expect(supabaseAdminMock.from).not.toHaveBeenCalled();
  });

  it('validates the body', async () => {
    for (const body of [{ ...valid, newEmail: 'not-an-email' }, { newEmail: 'new@example.com' }, null]) {
      expect((await POST(request(body))).status).toBe(400);
    }
    expect(supabaseAdminMock.from).not.toHaveBeenCalled();
  });

  it('rejects a wrong password without sending anything', async () => {
    supabaseAdminMock.queueResult(account());
    const res = await POST(request({ ...valid, currentPassword: 'wrong-password' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/password is incorrect/);
    expect(sendEmailChangeLink).not.toHaveBeenCalled();
    expect(isEmailTaken).not.toHaveBeenCalled();
  });

  it('rejects the current address (case-insensitively) and addresses in use', async () => {
    supabaseAdminMock.queueResult(account());
    expect((await POST(request({ ...valid, newEmail: 'Alice@Example.com' }))).status).toBe(400);

    vi.mocked(isEmailTaken).mockResolvedValue(true);
    supabaseAdminMock.queueResult(account());
    expect((await POST(request(valid))).status).toBe(409);
    expect(sendEmailChangeLink).not.toHaveBeenCalled();
  });

  it('refuses guests and inactive or missing accounts', async () => {
    supabaseAdminMock.queueResult(account({ is_guest: true, password_hash: null }));
    expect((await POST(request(valid))).status).toBe(400);
    supabaseAdminMock.queueResult(account({ is_active: false }));
    expect((await POST(request(valid))).status).toBe(401);
    supabaseAdminMock.queueResult(fail('not found'));
    expect((await POST(request(valid))).status).toBe(401);
  });

  it('returns 500 when the confirmation email cannot be sent, or a lookup throws', async () => {
    vi.mocked(sendEmailChangeLink).mockResolvedValue(false);
    supabaseAdminMock.queueResult(account());
    expect((await POST(request(valid))).status).toBe(500);

    vi.mocked(isEmailTaken).mockRejectedValue(new Error('lookup failed'));
    supabaseAdminMock.queueResult(account());
    expect((await POST(request(valid))).status).toBe(500);
  });
});

function builders() {
  return supabaseAdminMock.from.mock.results.map((r) => r.value);
}
