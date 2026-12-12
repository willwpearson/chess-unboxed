import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createSupabaseAdminMock, fail, ok } from '@/lib/supabase.test-utils';
import { setLogSink, type LogEntry } from '@/lib/logger';
import { signAuthToken } from '@/lib/jwt';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));
// Tokens here are real; treat their session as active.
vi.mock('@/lib/server/sessions', () => ({ isSessionActive: vi.fn().mockResolvedValue(true) }));

const applyRankedResultMock = vi.fn().mockResolvedValue(undefined);
vi.mock('@/lib/server/applyGameResult', () => ({ applyRankedResult: applyRankedResultMock }));

const { POST } = await import('./route');

const WHITE_ID = 'white-user-id';
const BLACK_ID = 'black-user-id';

function freshGameRow(overrides: Record<string, any> = {}) {
  return {
    id: 'game-1',
    mode: 'casual',
    variant: 'unboxed',
    status: 'in_progress',
    white_player_id: WHITE_ID,
    black_player_id: BLACK_ID,
    moves: [],
    turn: 'white',
    initial_time_sec: null,
    increment_sec: null,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

function postRequest(body: unknown, token?: string) {
  const headers = new Headers({ 'content-type': 'application/json' });
  if (token) headers.set('cookie', `auth-token=${token}`);
  return new NextRequest('http://localhost/api/games/game-1/move', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

function params(gameId = 'game-1') {
  return { params: Promise.resolve({ gameId }) };
}

describe('POST /api/games/[gameId]/move', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    applyRankedResultMock.mockClear();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('rejects an unauthenticated request', async () => {
    const res = await POST(postRequest({ from: 'e2', to: 'e4' }), params());
    expect(res.status).toBe(401);
  });

  it('rejects a malformed body', async () => {
    const token = signAuthToken({ sessionId: 'test-session', userId: WHITE_ID, username: 'white' });
    const res = await POST(postRequest({ from: 'e' }, token), params());
    expect(res.status).toBe(400);
  });

  it('returns 404 when the game does not exist', async () => {
    const token = signAuthToken({ sessionId: 'test-session', userId: WHITE_ID, username: 'white' });
    supabaseAdminMock.queueResult({ data: null, error: { message: 'not found' } });
    const res = await POST(postRequest({ from: 'e2', to: 'e4' }, token), params());
    expect(res.status).toBe(404);
  });

  it('rejects a user who is not a player in the game', async () => {
    const token = signAuthToken({ sessionId: 'test-session', userId: 'some-other-user', username: 'eve' });
    supabaseAdminMock.queueResult(ok(freshGameRow()));
    const res = await POST(postRequest({ from: 'e2', to: 'e4' }, token), params());
    expect(res.status).toBe(403);
  });

  it("rejects a move attempted out of turn (not this player's turn)", async () => {
    const token = signAuthToken({ sessionId: 'test-session', userId: BLACK_ID, username: 'black' });
    supabaseAdminMock.queueResult(ok(freshGameRow({ turn: 'white' })));
    const res = await POST(postRequest({ from: 'e7', to: 'e5' }, token), params());
    expect(res.status).toBe(409);
  });

  it('rejects an illegal move server-side, regardless of client claims', async () => {
    const token = signAuthToken({ sessionId: 'test-session', userId: WHITE_ID, username: 'white' });
    supabaseAdminMock.queueResult(ok(freshGameRow()));
    const res = await POST(postRequest({ from: 'e2', to: 'e5' }, token), params());
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.success).toBe(false);
  });

  it('accepts a legal move, persists it, and switches turn', async () => {
    const token = signAuthToken({ sessionId: 'test-session', userId: WHITE_ID, username: 'white' });
    supabaseAdminMock.queueResults([ok(freshGameRow()), ok(null)]);

    const res = await POST(postRequest({ from: 'e2', to: 'e4' }, token), params());
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.turn).toBe('black');
    expect(body.data.move.from).toBe('e2');
    expect(body.data.move.to).toBe('e4');

    const updateBuilder = supabaseAdminMock.from.mock.results[1].value;
    const updatePayload = updateBuilder.update.mock.calls[0][0];
    expect(updatePayload.turn).toBe('black');
    expect(updatePayload.moves).toHaveLength(1);
  });

  it('logs the game state when persisting a move fails', async () => {
    const entries: LogEntry[] = [];
    const restore = setLogSink((e) => entries.push(e));
    try {
      const token = signAuthToken({ sessionId: 'test-session', userId: WHITE_ID, username: 'white' });
      const moves = [{ from: 'e2', to: 'e4' }, { from: 'e7', to: 'e5' }];
      supabaseAdminMock.queueResults([ok(freshGameRow({ moves })), fail('connection reset')]);

      const res = await POST(postRequest({ from: 'g1', to: 'f3' }, token), params());
      expect(res.status).toBe(500);
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        level: 'error',
        msg: 'Failed to persist move',
        context: {
          err: { message: 'connection reset' },
          attempted: { from: 'g1', to: 'f3' },
          gameId: 'game-1',
          moves: 'e2e4 e7e5',
          moveCount: 2,
        },
      });
    } finally {
      restore();
    }
  });

  it('rejects bot games, since they are not driven through this endpoint', async () => {
    const token = signAuthToken({ sessionId: 'test-session', userId: WHITE_ID, username: 'white' });
    supabaseAdminMock.queueResult(ok(freshGameRow({ mode: 'bot' })));
    const res = await POST(postRequest({ from: 'e2', to: 'e4' }, token), params());
    expect(res.status).toBe(400);
  });

  describe('lag compensation', () => {
    const token = () => signAuthToken({ sessionId: 'test-session', userId: WHITE_ID, username: 'white' });
    // White has 1s on the clock and has been thinking for `thinkMs`.
    const timedRow = (thinkMs: number) =>
      freshGameRow({
        initial_time_sec: 60,
        increment_sec: 2,
        white_time_ms: 1000,
        black_time_ms: 60_000,
        last_move_at: new Date(Date.now() - thinkMs).toISOString(),
      });
    const storedWhiteTime = () => supabaseAdminMock.from.mock.results[1].value.update.mock.calls[0][0].white_time_ms;

    it("credits the mover's reported round trip before checking the flag", async () => {
      // 1.2s used of 1s: flagged without credit, saved by a 300ms round trip.
      supabaseAdminMock.queueResults([ok(timedRow(1200)), ok(null)]);
      const res = await POST(postRequest({ from: 'e2', to: 'e4', rttMs: 300 }, token()), params());
      expect(res.status).toBe(200);
      // 1000 - ~1200 + 300 + 2000 increment
      expect(storedWhiteTime()).toBeGreaterThan(2000);
      expect(storedWhiteTime()).toBeLessThanOrEqual(2100);
    });

    it('returns the new clock so the mover can re-sync', async () => {
      supabaseAdminMock.queueResults([ok(timedRow(100)), ok(null)]);
      const res = await POST(postRequest({ from: 'e2', to: 'e4' }, token()), params());
      const { data } = await res.json();
      expect(data.clock).toEqual({
        white_time_ms: storedWhiteTime(),
        black_time_ms: 60_000,
        last_move_at: supabaseAdminMock.from.mock.results[1].value.update.mock.calls[0][0].last_move_at,
      });
    });

    it('caps the credit, so a huge reported round trip cannot save a fallen flag', async () => {
      supabaseAdminMock.queueResults([ok(timedRow(2000)), ok(null)]);
      const res = await POST(postRequest({ from: 'e2', to: 'e4', rttMs: 60_000 }, token()), params());
      expect(res.status).toBe(409);
      expect((await res.json()).error).toBe('Your time has expired');
      expect(applyRankedResultMock).toHaveBeenCalledWith(expect.anything(), BLACK_ID);
    });

    it('gives no credit without a report', async () => {
      supabaseAdminMock.queueResults([ok(timedRow(1200)), ok(null)]);
      expect((await POST(postRequest({ from: 'e2', to: 'e4' }, token()), params())).status).toBe(409);
    });

    it('never credits more than the move took', async () => {
      supabaseAdminMock.queueResults([ok(timedRow(0)), ok(null)]);
      await POST(postRequest({ from: 'e2', to: 'e4', rttMs: 500 }, token()), params());
      // At most 1000 + elapsed(≈0, credited back) + 2000: the clock never goes up beyond the increment.
      expect(storedWhiteTime()).toBeLessThanOrEqual(3000);
    });

    it('rejects a malformed round trip', async () => {
      for (const rttMs of [-1, 1.5, 'fast', 60_001]) {
        expect((await POST(postRequest({ from: 'e2', to: 'e4', rttMs }, token()), params())).status).toBe(400);
      }
    });
  });
});
