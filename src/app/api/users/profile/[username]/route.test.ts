import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));

const { GET } = await import('./route');

const request = () => new NextRequest('http://localhost/api/users/profile/alice');
const params = (username = 'alice') => ({ params: Promise.resolve({ username }) });

const ROW = {
  id: 'u1',
  username: 'alice',
  display_name: 'Alice',
  bio: null,
  avatar_url: null,
  country: null,
  website: null,
  current_rating: 1300,
  peak_rating: 1350,
  total_games: 4,
  wins: 2,
  losses: 1,
  draws: 1,
  is_verified: true,
  created_at: '2026-01-01T00:00:00.000Z',
  last_seen: '2026-12-01T00:00:00.000Z',
};

describe('GET /api/users/profile/[username]', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    supabaseAdminMock.from.mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('returns the public profile of an active user', async () => {
    supabaseAdminMock.queueResult(ok(ROW));
    const res = await GET(request(), params());
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.user).toMatchObject({ id: 'u1', username: 'alice', display_name: 'Alice', current_rating: 1300 });

    const builder = supabaseAdminMock.from.mock.results[0].value;
    expect(builder.eq).toHaveBeenCalledWith('username', 'alice');
    expect(builder.eq).toHaveBeenCalledWith('is_active', true);
  });

  it('never selects or returns private account fields', async () => {
    // Even if the database handed them back, they must not reach the response.
    supabaseAdminMock.queueResult(ok({ ...ROW, email: 'alice@example.com', password_hash: 'x' }));
    const res = await GET(request(), params());
    const { data } = await res.json();
    expect(data.user).not.toHaveProperty('email');
    expect(data.user).not.toHaveProperty('password_hash');
    expect(JSON.stringify(data)).not.toContain('alice@example.com');

    const columns: string = supabaseAdminMock.from.mock.results[0].value.select.mock.calls[0][0];
    expect(columns).not.toMatch(/\bemail\b/);
    expect(columns).not.toMatch(/password/);
    expect(columns).not.toBe('*');
  });

  it('returns 404 for an unknown or inactive user', async () => {
    supabaseAdminMock.queueResult(fail('not found'));
    expect((await GET(request(), params())).status).toBe(404);
  });
});
