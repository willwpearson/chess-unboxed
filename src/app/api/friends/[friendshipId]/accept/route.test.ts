import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/server/authUser', () => ({ getAuthUserId: vi.fn() }));

const { POST } = await import('./route');
const { getAuthUserId } = await import('@/lib/server/authUser');

const FID = '11111111-1111-4111-8111-111111111111';
const req = () => new NextRequest(`http://localhost/api/friends/${FID}/accept`, { method: 'POST' });
const params = (friendshipId = FID) => ({ params: Promise.resolve({ friendshipId }) });
const pending = (o: Record<string, any> = {}) =>
  ok({ id: FID, requester_id: 'bob', addressee_id: 'me', status: 'pending', created_at: 'x', accepted_at: null, ...o });
const builders = () => supabaseAdminMock.from.mock.results.map((r) => r.value);

describe('POST /api/friends/[friendshipId]/accept', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    supabaseAdminMock.from.mockClear();
    vi.mocked(getAuthUserId).mockResolvedValue('me');
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('accepts a pending request sent to you, only while still pending', async () => {
    supabaseAdminMock.queueResults([pending(), ok([{ id: FID }])]);
    const res = await POST(req(), params());
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ friendshipId: FID, status: 'accepted' });
    expect(builders()[1].update).toHaveBeenCalledWith(expect.objectContaining({ status: 'accepted', accepted_at: expect.any(String) }));
    expect(builders()[1].eq).toHaveBeenCalledWith('status', 'pending');
  });

  it("can't be used by the person who sent the request", async () => {
    vi.mocked(getAuthUserId).mockResolvedValue('bob');
    supabaseAdminMock.queueResult(pending());
    expect((await POST(req(), params())).status).toBe(404);
    expect(supabaseAdminMock.from).toHaveBeenCalledTimes(1);
  });

  it('is a no-op for an already accepted friendship', async () => {
    supabaseAdminMock.queueResult(pending({ status: 'accepted' }));
    expect((await POST(req(), params())).status).toBe(200);
    expect(supabaseAdminMock.from).toHaveBeenCalledTimes(1);
  });

  it('returns 404 when the request was withdrawn mid-accept', async () => {
    supabaseAdminMock.queueResults([pending(), ok([])]);
    expect((await POST(req(), params())).status).toBe(404);
  });

  it('validates auth and the id, and reports failures', async () => {
    expect((await POST(req(), params('nope'))).status).toBe(400);
    vi.mocked(getAuthUserId).mockResolvedValue(null);
    expect((await POST(req(), params())).status).toBe(401);
    vi.mocked(getAuthUserId).mockResolvedValue('me');
    supabaseAdminMock.queueResults([pending(), fail('db down')]);
    expect((await POST(req(), params())).status).toBe(500);
  });
});
