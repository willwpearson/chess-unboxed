import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import jwt from 'jsonwebtoken';
import { createSupabaseAdminMock, fail, ok } from '@/lib/supabase.test-utils';
import { JWT_SECRET, signAuthToken } from '@/lib/jwt';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));

const { POST } = await import('./route');

const logout = (token?: string) =>
  POST(new NextRequest('http://localhost/api/auth/logout', { method: 'POST', headers: token ? { cookie: `auth-token=${token}` } : {} }));

beforeEach(() => {
  supabaseAdminMock.reset();
  supabaseAdminMock.from.mockClear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('POST /api/auth/logout', () => {
  it('revokes only the session this token belongs to, and clears the cookie', async () => {
    supabaseAdminMock.queueResult(ok(null));
    const res = await logout(signAuthToken({ userId: 'u1', sessionId: 'this-device', username: 'alice' }));
    expect(res.status).toBe(200);

    const update = supabaseAdminMock.from.mock.results[0].value;
    expect(supabaseAdminMock.from).toHaveBeenCalledWith('user_sessions');
    expect(update.update).toHaveBeenCalledWith({ is_active: false });
    expect(update.eq).toHaveBeenCalledWith('id', 'this-device');
    expect(update.eq).toHaveBeenCalledWith('user_id', 'u1');
    expect(res.cookies.get('auth-token')?.value).toBe('');
  });

  it('clears the cookie even without a token, with a bad or session-less token, or if revoking fails', async () => {
    expect((await logout()).cookies.get('auth-token')?.value).toBe('');
    expect((await logout('garbage')).cookies.get('auth-token')?.value).toBe('');
    const legacy = jwt.sign({ userId: 'u1', username: 'alice' }, JWT_SECRET);
    expect((await logout(legacy)).cookies.get('auth-token')?.value).toBe('');
    expect(supabaseAdminMock.from).not.toHaveBeenCalled();

    supabaseAdminMock.queueResult(fail('db down'));
    const res = await logout(signAuthToken({ userId: 'u1', sessionId: 's1', username: 'alice' }));
    expect(res.status).toBe(200);
    expect(res.cookies.get('auth-token')?.value).toBe('');
  });
});
