import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, ok } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/server/authUser', () => ({ getAuthSession: vi.fn() }));
vi.mock('@/lib/server/abandonment', () => ({
  sweepAbandonedGamesForUser: vi.fn().mockResolvedValue(undefined),
  sweepGloballyAbandonedGames: vi.fn().mockResolvedValue(undefined),
}));

const { GET } = await import('./route');
const { getAuthSession } = await import('@/lib/server/authUser');

const me = () => GET(new NextRequest('http://localhost/api/auth/me'));
const user = (o: Record<string, any> = {}) => ({ id: 'u1', username: 'alice', is_active: true, is_guest: false, password_hash: 'hash', ...o });

beforeEach(() => {
  supabaseAdminMock.reset();
  vi.mocked(getAuthSession).mockResolvedValue({ userId: 'u1', sessionId: 's1' });
});

describe('GET /api/auth/me', () => {
  it('returns 401 when the session is missing, revoked or expired', async () => {
    vi.mocked(getAuthSession).mockResolvedValue(null);
    const res = await me();
    expect(res.status).toBe(401);
    expect(supabaseAdminMock.from).not.toHaveBeenCalledWith('users');
  });

  it('returns the user without the password hash, with the guest flag from the account', async () => {
    supabaseAdminMock.queueResults([ok(user({ is_guest: true })), ok(null)]); // user, last_seen update
    const res = await me();
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.user.username).toBe('alice');
    expect(data.user.password_hash).toBeUndefined();
    expect(data.isGuest).toBe(true);
  });

  it('refuses a deactivated account', async () => {
    supabaseAdminMock.queueResult(ok(user({ is_active: false })));
    expect((await me()).status).toBe(401);
  });
});
