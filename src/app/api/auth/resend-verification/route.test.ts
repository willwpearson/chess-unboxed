import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/server/authUser', () => ({ getAuthUserId: vi.fn(() => 'user-1') }));
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(() => ({ allowed: true })) }));
vi.mock('@/lib/server/emailVerification', () => ({ sendVerificationLink: vi.fn(async () => true) }));

const { POST } = await import('./route');
const { getAuthUserId } = await import('@/lib/server/authUser');
const { rateLimit } = await import('@/lib/rateLimit');
const { sendVerificationLink } = await import('@/lib/server/emailVerification');

const request = () => new NextRequest('http://localhost/api/auth/resend-verification', { method: 'POST' });
const user = (o: Record<string, any> = {}) => ({
  id: 'user-1',
  email: 'alice@example.com',
  is_guest: false,
  is_active: true,
  is_verified: false,
  ...o,
});

describe('POST /api/auth/resend-verification', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    vi.mocked(getAuthUserId).mockResolvedValue('user-1');
    vi.mocked(rateLimit).mockReturnValue({ allowed: true } as any);
    vi.mocked(sendVerificationLink).mockReset().mockResolvedValue(true);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('sends a new link to an unverified account', async () => {
    supabaseAdminMock.queueResult(ok(user()));
    const res = await POST(request());
    expect(res.status).toBe(200);
    expect((await res.json()).data.alreadyVerified).toBe(false);
    expect(sendVerificationLink).toHaveBeenCalledWith({ id: 'user-1', email: 'alice@example.com' });
  });

  it('requires a session', async () => {
    vi.mocked(getAuthUserId).mockResolvedValue(null);
    expect((await POST(request())).status).toBe(401);
    expect(supabaseAdminMock.from).not.toHaveBeenCalled();
  });

  it('is rate limited per account', async () => {
    vi.mocked(rateLimit).mockReturnValue({ allowed: false, retryAfterSeconds: 60 } as any);
    expect((await POST(request())).status).toBe(429);
    expect(rateLimit).toHaveBeenCalledWith('resend-verification:user-1', 3, expect.any(Number));
  });

  it('does not send to verified accounts', async () => {
    supabaseAdminMock.queueResult(ok(user({ is_verified: true })));
    const res = await POST(request());
    expect((await res.json()).data.alreadyVerified).toBe(true);
    expect(sendVerificationLink).not.toHaveBeenCalled();
  });

  it('refuses guests, accounts without email, and missing or inactive users', async () => {
    supabaseAdminMock.queueResult(ok(user({ is_guest: true })));
    expect((await POST(request())).status).toBe(400);
    supabaseAdminMock.queueResult(ok(user({ email: null })));
    expect((await POST(request())).status).toBe(400);
    supabaseAdminMock.queueResult(ok(user({ is_active: false })));
    expect((await POST(request())).status).toBe(404);
    supabaseAdminMock.queueResult(fail('not found'));
    expect((await POST(request())).status).toBe(404);
    expect(sendVerificationLink).not.toHaveBeenCalled();
  });

  it('returns 500 when the email could not be sent', async () => {
    supabaseAdminMock.queueResult(ok(user()));
    vi.mocked(sendVerificationLink).mockResolvedValue(false);
    expect((await POST(request())).status).toBe(500);
  });
});
