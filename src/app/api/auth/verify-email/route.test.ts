import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/rateLimit', () => ({
  rateLimit: vi.fn(() => ({ allowed: true })),
  getClientIp: vi.fn(() => 'test-ip'),
}));
vi.mock('@/lib/server/emailVerification', () => ({ redeemVerificationToken: vi.fn() }));

const { POST } = await import('./route');
const { rateLimit } = await import('@/lib/rateLimit');
const { redeemVerificationToken } = await import('@/lib/server/emailVerification');

const TOKEN = 'b'.repeat(64);
const request = (body: unknown) =>
  new NextRequest('http://localhost/api/auth/verify-email', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('POST /api/auth/verify-email', () => {
  beforeEach(() => {
    vi.mocked(rateLimit).mockReturnValue({ allowed: true } as any);
    vi.mocked(redeemVerificationToken).mockReset();
  });

  it('verifies with a valid token', async () => {
    vi.mocked(redeemVerificationToken).mockResolvedValue({ ok: true, userId: 'user-1', purpose: 'verify' });
    const res = await POST(request({ token: TOKEN }));
    expect(res.status).toBe(200);
    expect((await res.json()).data.purpose).toBe('verify');
    expect(redeemVerificationToken).toHaveBeenCalledWith(TOKEN);
  });

  it('reports a completed email change', async () => {
    vi.mocked(redeemVerificationToken).mockResolvedValue({ ok: true, userId: 'user-1', purpose: 'change_email' });
    const body = await (await POST(request({ token: TOKEN }))).json();
    expect(body.data).toEqual({ purpose: 'change_email', message: 'Your email address has been changed.' });
  });

  it('returns 409 when the new address was claimed by another account meanwhile', async () => {
    vi.mocked(redeemVerificationToken).mockResolvedValue({ ok: false, reason: 'email-taken' });
    expect((await POST(request({ token: TOKEN }))).status).toBe(409);
  });

  it('rejects malformed tokens before any lookup', async () => {
    for (const body of [{}, { token: 'short' }, { token: 'Z'.repeat(64) }, null]) {
      expect((await POST(request(body))).status).toBe(400);
    }
    expect(redeemVerificationToken).not.toHaveBeenCalled();
  });

  it('returns 400 for an invalid or used token and 500 for a server error', async () => {
    vi.mocked(redeemVerificationToken).mockResolvedValueOnce({ ok: false, reason: 'invalid' });
    expect((await POST(request({ token: TOKEN }))).status).toBe(400);
    vi.mocked(redeemVerificationToken).mockResolvedValueOnce({ ok: false, reason: 'error' });
    expect((await POST(request({ token: TOKEN }))).status).toBe(500);
  });

  it('is rate limited per IP', async () => {
    vi.mocked(rateLimit).mockReturnValue({ allowed: false, retryAfterSeconds: 60 } as any);
    const res = await POST(request({ token: TOKEN }));
    expect(res.status).toBe(429);
    expect(rateLimit).toHaveBeenCalledWith('verify-email:test-ip', expect.any(Number), expect.any(Number));
  });
});
