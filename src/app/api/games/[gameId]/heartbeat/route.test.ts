import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/server/authUser', () => ({ getAuthUserId: vi.fn() }));
vi.mock('@/lib/server/abandonment', () => ({ recordHeartbeatAndCheckAbandonment: vi.fn() }));
vi.mock('@/lib/server/lastSeen', () => ({ touchLastSeen: vi.fn() }));

const { POST } = await import('./route');
const { getAuthUserId } = await import('@/lib/server/authUser');
const { recordHeartbeatAndCheckAbandonment } = await import('@/lib/server/abandonment');
const { touchLastSeen } = await import('@/lib/server/lastSeen');

const req = () => new NextRequest('http://localhost/api/games/g1/heartbeat', { method: 'POST' });
const params = { params: Promise.resolve({ gameId: 'g1' }) };
const game = (o: Record<string, any> = {}) => ({ id: 'g1', white_player_id: 'w', black_player_id: 'b', status: 'in_progress', winner_id: null, ...o });

describe('POST /api/games/[gameId]/heartbeat', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    vi.mocked(getAuthUserId).mockResolvedValue('b');
    vi.mocked(touchLastSeen).mockReset();
    vi.mocked(recordHeartbeatAndCheckAbandonment).mockResolvedValue({ abandoned: false, game: null } as any);
  });

  it("records the player's heartbeat and refreshes their presence", async () => {
    supabaseAdminMock.queueResult(ok(game()));
    const res = await POST(req(), params);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ status: 'in_progress', winnerId: null, abandoned: false });
    expect(recordHeartbeatAndCheckAbandonment).toHaveBeenCalledWith(expect.objectContaining({ id: 'g1' }), 'black', 'b');
    expect(touchLastSeen).toHaveBeenCalledWith('b');
  });

  it('reports an abandonment', async () => {
    vi.mocked(recordHeartbeatAndCheckAbandonment).mockResolvedValue({
      abandoned: true,
      game: game({ status: 'abandoned', winner_id: 'b' }),
    } as any);
    supabaseAdminMock.queueResult(ok(game()));
    expect((await (await POST(req(), params)).json()).data).toEqual({ status: 'abandoned', winnerId: 'b', abandoned: true });
  });

  it('does nothing for a finished game', async () => {
    supabaseAdminMock.queueResult(ok(game({ status: 'completed', winner_id: 'w' })));
    expect((await (await POST(req(), params)).json()).data).toEqual({ status: 'completed', winnerId: 'w', abandoned: false });
    expect(recordHeartbeatAndCheckAbandonment).not.toHaveBeenCalled();
    expect(touchLastSeen).not.toHaveBeenCalled();
  });

  it('rejects non-players, unknown games and signed-out callers', async () => {
    vi.mocked(getAuthUserId).mockResolvedValue('stranger');
    supabaseAdminMock.queueResult(ok(game()));
    expect((await POST(req(), params)).status).toBe(403);

    supabaseAdminMock.queueResult(fail('no row'));
    expect((await POST(req(), params)).status).toBe(404);

    vi.mocked(getAuthUserId).mockResolvedValue(null);
    expect((await POST(req(), params)).status).toBe(401);
    expect(touchLastSeen).not.toHaveBeenCalled();
  });
});
