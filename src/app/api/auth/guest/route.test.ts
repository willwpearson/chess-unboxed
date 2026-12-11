import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, fail, ok } from '@/lib/supabase.test-utils';
import { verifyAuthToken } from '@/lib/jwt';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/rateLimit', () => ({ rateLimit: vi.fn(() => ({ allowed: true })), getClientIp: vi.fn(() => 'ip') }));

const { POST } = await import('./route');

const createGuest = () => POST(new NextRequest('http://localhost/api/auth/guest', { method: 'POST', body: '{}' }));
const guestRow = { id: 'g1', username: 'Guest_abc', is_guest: true, is_active: true };

beforeEach(() => {
  supabaseAdminMock.reset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('POST /api/auth/guest', () => {
  it('issues a token that names a new session', async () => {
    supabaseAdminMock.queueResults([ok(guestRow), ok({ id: 'guest-session' })]);
    const res = await createGuest();
    expect(res.status).toBe(200);
    const token = res.cookies.get('auth-token')!.value;
    expect(verifyAuthToken(token)).toMatchObject({ userId: 'g1', sessionId: 'guest-session', isGuest: true });
  });

  it('fails rather than issuing a token when the session cannot be saved', async () => {
    supabaseAdminMock.queueResults([ok(guestRow), fail('db down')]);
    const res = await createGuest();
    expect(res.status).toBe(500);
    expect(res.cookies.get('auth-token')).toBeUndefined();
  });
});
