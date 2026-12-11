import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { createSupabaseAdminMock, fail, ok } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(() => ({ allowed: true })) }));
vi.mock('@/lib/server/authUser', () => ({ getAuthUserId: vi.fn() }));
vi.mock('@/lib/server/accountDeletion', () => ({ anonymiseAccount: vi.fn().mockResolvedValue(undefined) }));

const { DELETE } = await import('./route');
const { rateLimit } = await import('@/lib/rateLimit');
const { getAuthUserId } = await import('@/lib/server/authUser');
const { anonymiseAccount } = await import('@/lib/server/accountDeletion');

const HASH = await bcrypt.hash('hunter22', 4);
const valid = { password: 'hunter22', confirmText: 'DELETE' };
const userRow = (o: Record<string, any> = {}) => ok({ id: 'u1', password_hash: HASH, is_active: true, is_guest: false, ...o });
const del = (body: unknown) =>
  DELETE(new NextRequest('http://localhost/api/users/delete-account', { method: 'DELETE', body: typeof body === 'string' ? body : JSON.stringify(body) }));

beforeEach(() => {
  supabaseAdminMock.reset();
  supabaseAdminMock.from.mockClear();
  vi.mocked(getAuthUserId).mockResolvedValue('u1');
  vi.mocked(rateLimit).mockReturnValue({ allowed: true });
  vi.mocked(anonymiseAccount).mockReset().mockResolvedValue(undefined);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('DELETE /api/users/delete-account', () => {
  it('requires an active session', async () => {
    vi.mocked(getAuthUserId).mockResolvedValue(null);
    expect((await del(valid)).status).toBe(401);
    expect(anonymiseAccount).not.toHaveBeenCalled();
  });

  it('rate limits per user before checking anything else', async () => {
    vi.mocked(rateLimit).mockReturnValue({ allowed: false, retryAfterSeconds: 60 });
    const res = await del(valid);
    expect(res.status).toBe(429);
    expect(rateLimit).toHaveBeenCalledWith('delete-account:u1', 5, 15 * 60 * 1000);
    expect(supabaseAdminMock.from).not.toHaveBeenCalled();
  });

  it('validates the body: password required, DELETE typed exactly', async () => {
    for (const body of [{ confirmText: 'DELETE' }, { password: '', confirmText: 'DELETE' }, { password: 'x', confirmText: 'delete' }, '{nope']) {
      expect((await del(body)).status).toBe(400);
    }
    expect(supabaseAdminMock.from).not.toHaveBeenCalled();
  });

  it('refuses a wrong password, guests and missing or inactive users without deleting', async () => {
    supabaseAdminMock.queueResult(userRow());
    const wrong = await del({ ...valid, password: 'nope' });
    expect(wrong.status).toBe(400);
    expect((await wrong.json()).error).toBe('Incorrect password');

    supabaseAdminMock.queueResult(userRow({ is_guest: true, password_hash: null }));
    expect((await del(valid)).status).toBe(400);

    supabaseAdminMock.queueResult(userRow({ is_active: false }));
    expect((await del(valid)).status).toBe(401);

    supabaseAdminMock.queueResult(fail('not found'));
    expect((await del(valid)).status).toBe(401);

    expect(anonymiseAccount).not.toHaveBeenCalled();
  });

  it('anonymises the account and clears the cookie', async () => {
    supabaseAdminMock.queueResult(userRow());
    const res = await del(valid);
    expect(res.status).toBe(200);
    expect(anonymiseAccount).toHaveBeenCalledWith('u1');
    expect(res.cookies.get('auth-token')?.value).toBe('');
    // Reads through the service-role client by exact id, no string-built filter.
    expect(supabaseAdminMock.from.mock.results[0].value.eq).toHaveBeenCalledWith('id', 'u1');
  });

  it('reports a failed deletion so the user can retry, keeping them signed in', async () => {
    supabaseAdminMock.queueResult(userRow());
    vi.mocked(anonymiseAccount).mockRejectedValue(new Error('db down'));
    const res = await del(valid);
    expect(res.status).toBe(500);
    expect(res.cookies.get('auth-token')).toBeUndefined();
  });
});
