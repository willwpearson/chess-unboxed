import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';
import { verifyAuthToken } from '@/lib/jwt';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));

// rateLimit is an in-memory module-level singleton shared across every test
// in this file (keyed by client IP, which is constant here); mock it out so
// test count/order can never brush up against its 5-attempts/15min ceiling.
vi.mock('@/lib/rateLimit', () => ({
  rateLimit: vi.fn(() => ({ allowed: true })),
  getClientIp: vi.fn(() => 'test-ip'),
}));

const { POST } = await import('./route');
const { rateLimit } = await import('@/lib/rateLimit');

function loginRequest(body: unknown) {
  return new NextRequest('http://localhost/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function userRow(overrides: Record<string, any> = {}) {
  return {
    id: 'user-1',
    username: 'alice',
    email: 'alice@example.com',
    password_hash: await bcrypt.hash('correct-password', 4),
    is_active: true,
    ...overrides,
  };
}

describe('POST /api/auth/login', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    vi.mocked(rateLimit).mockReturnValue({ allowed: true });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('returns 429 once the caller has exceeded the login rate limit', async () => {
    vi.mocked(rateLimit).mockReturnValue({ allowed: false, retryAfterSeconds: 42 });
    const res = await POST(loginRequest({ identifier: 'alice', password: 'x' }));
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('42');
  });

  it('rejects a malformed body', async () => {
    const res = await POST(loginRequest({ identifier: '' }));
    expect(res.status).toBe(400);
  });

  it('rejects an unknown identifier', async () => {
    supabaseAdminMock.queueResults([ok([]), ok([])]); // no email match, no username match
    const res = await POST(loginRequest({ identifier: 'nobody', password: 'whatever' }));
    expect(res.status).toBe(401);
  });

  it('rejects a deactivated account', async () => {
    supabaseAdminMock.queueResult(ok([await userRow({ is_active: false })]));
    const res = await POST(loginRequest({ identifier: 'alice', password: 'correct-password' }));
    expect(res.status).toBe(401);
  });

  it('rejects an incorrect password', async () => {
    supabaseAdminMock.queueResult(ok([await userRow()]));
    const res = await POST(loginRequest({ identifier: 'alice', password: 'wrong-password' }));
    expect(res.status).toBe(401);
  });

  it('logs in successfully with the correct password, sets a cookie, and never returns the password hash', async () => {
    supabaseAdminMock.queueResults([
      ok([await userRow()]), // user lookup (email match)
      ok(null), // last_seen update
      ok({ id: 'sess-1' }), // session insert
    ]);

    const res = await POST(loginRequest({ identifier: 'alice', password: 'correct-password' }));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.user.password_hash).toBeUndefined();
    expect(typeof body.data.token).toBe('string');
    expect(res.cookies.get('auth-token')?.value).toBe(body.data.token);
    // The token names the session it was issued with.
    expect(verifyAuthToken(body.data.token).sessionId).toBe('sess-1');
  });

  it('fails rather than issuing a token when the session cannot be saved', async () => {
    supabaseAdminMock.queueResults([ok([await userRow()]), ok(null), fail('db down')]);
    const res = await POST(loginRequest({ identifier: 'alice', password: 'correct-password' }));
    expect(res.status).toBe(500);
    expect(res.cookies.get('auth-token')).toBeUndefined();
  });

  it('falls back to a username match when no email matches', async () => {
    supabaseAdminMock.queueResults([
      ok([]), // email lookup
      ok([await userRow()]), // username lookup
      ok(null), // last_seen update
      ok({ id: 'sess-1' }), // session insert
    ]);
    const res = await POST(loginRequest({ identifier: 'alice', password: 'correct-password' }));
    expect(res.status).toBe(200);
  });

  it('never interpolates the identifier into a PostgREST filter string', async () => {
    const injection = 'x,and(username.eq.alice,password_hash.like.$2a*)';
    supabaseAdminMock.queueResults([ok([]), ok([])]);
    const res = await POST(loginRequest({ identifier: injection, password: 'whatever' }));
    expect(res.status).toBe(401);

    const builders = supabaseAdminMock.from.mock.results.map((r) => r.value);
    for (const builder of builders) {
      expect(builder.or).not.toHaveBeenCalled();
    }
    expect(builders[0].eq).toHaveBeenCalledWith('email', injection);
    expect(builders[1].eq).toHaveBeenCalledWith('username', injection);
  });

  it('returns 500 rather than 401 when the user lookup itself fails', async () => {
    supabaseAdminMock.queueResult({ data: null, error: { message: 'db down' } });
    const res = await POST(loginRequest({ identifier: 'alice', password: 'correct-password' }));
    expect(res.status).toBe(500);
  });
});
