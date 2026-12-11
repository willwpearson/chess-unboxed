import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
vi.mock('@/lib/server/authUser', () => ({ getAuthUserId: vi.fn(() => 'white-id') }));

const { loadGameForPlayer } = await import('./playerGame');
const { getAuthUserId } = await import('@/lib/server/authUser');

const request = new NextRequest('http://localhost/api/games/game-1/x', { method: 'POST' });
const game = { id: 'game-1', white_player_id: 'white-id', black_player_id: 'black-id' };

describe('loadGameForPlayer', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    vi.mocked(getAuthUserId).mockResolvedValue('white-id');
  });

  it('returns 401 without a session, before querying', async () => {
    vi.mocked(getAuthUserId).mockResolvedValue(null);
    const result = await loadGameForPlayer(request, 'game-1');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
    expect(supabaseAdminMock.from).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown game', async () => {
    supabaseAdminMock.queueResult(fail('not found'));
    const result = await loadGameForPlayer(request, 'game-1');
    if (!result.ok) expect(result.response.status).toBe(404);
    else throw new Error('expected failure');
  });

  it('returns 403 for someone who is not playing', async () => {
    vi.mocked(getAuthUserId).mockResolvedValue('spectator-id');
    supabaseAdminMock.queueResult(ok(game));
    const result = await loadGameForPlayer(request, 'game-1');
    if (!result.ok) expect(result.response.status).toBe(403);
    else throw new Error('expected failure');
  });

  it('resolves white and black players with their opponents', async () => {
    supabaseAdminMock.queueResult(ok(game));
    const asWhite = await loadGameForPlayer(request, 'game-1');
    expect(asWhite.ok && asWhite.value).toMatchObject({ myColor: 'white', userId: 'white-id', opponentId: 'black-id' });

    vi.mocked(getAuthUserId).mockResolvedValue('black-id');
    supabaseAdminMock.queueResult(ok(game));
    const asBlack = await loadGameForPlayer(request, 'game-1');
    expect(asBlack.ok && asBlack.value).toMatchObject({ myColor: 'black', opponentId: 'white-id' });
  });
});
