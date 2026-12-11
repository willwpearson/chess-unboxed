import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/server/authUser', () => ({ getAuthUserId: vi.fn() }));

const { POST } = await import('./route');
const { getAuthUserId } = await import('@/lib/server/authUser');

const req = () => new NextRequest('http://localhost/api/lobbies/lobby-1/cancel', { method: 'POST' });
const params = { params: Promise.resolve({ lobbyId: 'lobby-1' }) };
const lobby = (o: Record<string, any> = {}) => ok({ id: 'lobby-1', host_id: 'host', invited_user_id: 'friend', status: 'waiting', ...o });
const update = () => supabaseAdminMock.from.mock.results[1].value;

describe('POST /api/lobbies/[lobbyId]/cancel', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    supabaseAdminMock.from.mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('lets the host cancel', async () => {
    vi.mocked(getAuthUserId).mockResolvedValue('host');
    supabaseAdminMock.queueResults([lobby(), ok(null)]);
    expect((await POST(req(), params)).status).toBe(200);
    expect(update().update).toHaveBeenCalledWith(expect.objectContaining({ status: 'cancelled' }));
    expect(update().eq).toHaveBeenCalledWith('status', 'waiting');
  });

  it('lets the challenged friend decline', async () => {
    vi.mocked(getAuthUserId).mockResolvedValue('friend');
    supabaseAdminMock.queueResults([lobby(), ok(null)]);
    expect((await POST(req(), params)).status).toBe(200);
    expect(update().update).toHaveBeenCalledWith(expect.objectContaining({ status: 'declined' }));
  });

  it('refuses anyone else, and lobbies that are no longer waiting', async () => {
    vi.mocked(getAuthUserId).mockResolvedValue('stranger');
    supabaseAdminMock.queueResult(lobby());
    expect((await POST(req(), params)).status).toBe(403);
    supabaseAdminMock.queueResult(lobby({ invited_user_id: null }));
    expect((await POST(req(), params)).status).toBe(403);

    vi.mocked(getAuthUserId).mockResolvedValue('host');
    supabaseAdminMock.queueResult(lobby({ status: 'active' }));
    expect((await POST(req(), params)).status).toBe(409);

    supabaseAdminMock.queueResult(fail('no row'));
    expect((await POST(req(), params)).status).toBe(404);
  });
});
