import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/server/authUser', () => ({ getAuthUserId: vi.fn() }));

const { DELETE } = await import('./route');
const { getAuthUserId } = await import('@/lib/server/authUser');

const FID = '11111111-1111-4111-8111-111111111111';
const req = () => new NextRequest(`http://localhost/api/friends/${FID}`, { method: 'DELETE' });
const params = (friendshipId = FID) => ({ params: Promise.resolve({ friendshipId }) });
const row = ok({ id: FID, requester_id: 'me', addressee_id: 'bob', status: 'accepted', created_at: 'x', accepted_at: null });
const builders = () => supabaseAdminMock.from.mock.results.map((r) => r.value);

describe('DELETE /api/friends/[friendshipId]', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    supabaseAdminMock.from.mockClear();
    vi.mocked(getAuthUserId).mockResolvedValue('me');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('removes the friendship and withdraws open challenges both ways', async () => {
    supabaseAdminMock.queueResults([row, ok(null), ok(null), ok(null)]);
    const res = await DELETE(req(), params());
    expect(res.status).toBe(200);

    const [, del, mine, theirs] = builders();
    expect(del.delete).toHaveBeenCalled();
    expect(del.eq).toHaveBeenCalledWith('id', FID);
    expect(mine.eq).toHaveBeenCalledWith('host_id', 'me');
    expect(mine.eq).toHaveBeenCalledWith('invited_user_id', 'bob');
    expect(theirs.eq).toHaveBeenCalledWith('host_id', 'bob');
    expect(theirs.eq).toHaveBeenCalledWith('invited_user_id', 'me');
    expect(theirs.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'cancelled' }));
    expect(theirs.eq).toHaveBeenCalledWith('status', 'waiting');
  });

  it("works for the other side too, and hides rows you aren't in", async () => {
    vi.mocked(getAuthUserId).mockResolvedValue('bob');
    supabaseAdminMock.queueResults([row, ok(null), ok(null), ok(null)]);
    expect((await DELETE(req(), params())).status).toBe(200);

    vi.mocked(getAuthUserId).mockResolvedValue('stranger');
    supabaseAdminMock.from.mockClear();
    supabaseAdminMock.queueResult(row);
    expect((await DELETE(req(), params())).status).toBe(404);
    // Only the lookup ran: nothing was deleted or cancelled.
    expect(supabaseAdminMock.from).toHaveBeenCalledTimes(1);
  });

  it('validates auth and the id', async () => {
    expect((await DELETE(req(), params('not-a-uuid'))).status).toBe(400);
    vi.mocked(getAuthUserId).mockResolvedValue(null);
    expect((await DELETE(req(), params())).status).toBe(401);
    expect(supabaseAdminMock.from).not.toHaveBeenCalled();
  });

  it('returns 500 when the delete fails', async () => {
    supabaseAdminMock.queueResults([row, fail('db down')]);
    expect((await DELETE(req(), params())).status).toBe(500);
  });
});
