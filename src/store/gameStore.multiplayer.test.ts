import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Captures the Realtime UPDATE handler so tests can push server rows into the
// store the same way Supabase would.
let realtimeHandler: ((payload: { new: Record<string, any> }) => void) | null = null;
const channelStub = {
  on: vi.fn((_event: string, _filter: unknown, handler: typeof realtimeHandler) => {
    realtimeHandler = handler;
    return channelStub;
  }),
  subscribe: vi.fn(() => channelStub),
};
vi.mock('@/lib/supabase', () => ({
  supabase: { channel: vi.fn(() => channelStub), removeChannel: vi.fn() },
}));

const { useGameStore } = await import('./gameStore');

const GAME_ID = 'game-1';
const WHITE_ID = 'white-user';
const BLACK_ID = 'black-user';

function gameRow(overrides: Record<string, any> = {}) {
  return {
    id: GAME_ID,
    mode: 'ranked',
    variant: 'unboxed',
    status: 'in_progress',
    white_player_id: WHITE_ID,
    black_player_id: BLACK_ID,
    winner_id: null,
    moves: [],
    time_control: 'blitz',
    initial_time_sec: 300,
    increment_sec: 0,
    white_time_ms: 300000,
    black_time_ms: 300000,
    draw_offered_by: null,
    rating_change_white: null,
    rating_change_black: null,
    ...overrides,
  };
}

function mockGameFetch(row: Record<string, any>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ game: row }), { status: 200 }))
  );
}

const initialState = useGameStore.getState();

describe('gameStore multiplayer rating result', () => {
  beforeEach(() => {
    vi.useFakeTimers(); // keeps the heartbeat interval from firing
    useGameStore.setState(initialState, true);
    realtimeHandler = null;
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    useGameStore.getState().unsubscribeFromGame();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('starts with no rating result for a game in progress', async () => {
    mockGameFetch(gameRow());
    expect(await useGameStore.getState().initializeMultiplayerGame(GAME_ID, WHITE_ID)).toBe(true);
    expect(useGameStore.getState().myRatingResult).toBeNull();
  });

  it('picks up the rating change when the server writes it after the game ends', async () => {
    mockGameFetch(gameRow());
    await useGameStore.getState().initializeMultiplayerGame(GAME_ID, BLACK_ID);
    expect(realtimeHandler).not.toBeNull();

    // First update: game over, deltas not written yet.
    realtimeHandler!({ new: gameRow({ status: 'completed', winner_id: WHITE_ID }) });
    expect(useGameStore.getState().currentGame?.status).toBe('finished');
    expect(useGameStore.getState().myRatingResult).toBeNull();

    // Second update: applyRankedResult has written the deltas.
    realtimeHandler!({
      new: gameRow({ status: 'completed', winner_id: WHITE_ID, rating_change_white: 12, rating_change_black: -12 }),
    });
    expect(useGameStore.getState().myRatingResult).toEqual({ delta: -12, timeControl: 'blitz' });
  });

  it('reads the rating change straight away when opening an already-rated finished game', async () => {
    mockGameFetch(gameRow({ status: 'completed', winner_id: WHITE_ID, rating_change_white: 9, rating_change_black: -9 }));
    await useGameStore.getState().initializeMultiplayerGame(GAME_ID, WHITE_ID);
    expect(useGameStore.getState().myRatingResult).toEqual({ delta: 9, timeControl: 'blitz' });
  });

  it('clears the rating result when leaving the game', async () => {
    mockGameFetch(gameRow({ status: 'completed', winner_id: WHITE_ID, rating_change_white: 9, rating_change_black: -9 }));
    await useGameStore.getState().initializeMultiplayerGame(GAME_ID, WHITE_ID);
    useGameStore.getState().unsubscribeFromGame();
    expect(useGameStore.getState().myRatingResult).toBeNull();
  });

  it("exposes the opponent's draw offer and declines it", async () => {
    mockGameFetch(gameRow({ draw_offered_by: BLACK_ID }));
    await useGameStore.getState().initializeMultiplayerGame(GAME_ID, WHITE_ID);
    expect(useGameStore.getState().drawOfferedBy).toBe('black');

    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await useGameStore.getState().declineDraw();

    expect(fetchMock).toHaveBeenCalledWith(`/api/games/${GAME_ID}/draw-decline`, expect.objectContaining({ method: 'POST' }));
    expect(useGameStore.getState().drawOfferedBy).toBeNull();
  });

  it('tells the offerer their draw was declined, and keeps the notice across later updates', async () => {
    mockGameFetch(gameRow({ draw_offered_by: WHITE_ID }));
    await useGameStore.getState().initializeMultiplayerGame(GAME_ID, WHITE_ID);

    realtimeHandler!({ new: gameRow({ draw_offered_by: null }) });
    expect(useGameStore.getState().drawDeclined).toBe(true);

    realtimeHandler!({ new: gameRow({ draw_offered_by: null, white_time_ms: 290000 }) });
    expect(useGameStore.getState().drawDeclined).toBe(true);
  });

  it('tracks a rematch offer from the opponent and the game it turns into', async () => {
    mockGameFetch(gameRow({ status: 'completed', winner_id: WHITE_ID }));
    await useGameStore.getState().initializeMultiplayerGame(GAME_ID, WHITE_ID);

    realtimeHandler!({ new: gameRow({ status: 'completed', winner_id: WHITE_ID, rematch_offered_by: BLACK_ID }) });
    expect(useGameStore.getState().rematchOfferedBy).toBe('black');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ success: true, data: { gameId: 'game-2' } }), { status: 200 }))
    );
    await useGameStore.getState().acceptRematch();
    expect(useGameStore.getState().rematchGameId).toBe('game-2');
  });

  it('records my rematch offer, then flags it as declined when it disappears', async () => {
    mockGameFetch(gameRow({ status: 'completed', winner_id: WHITE_ID }));
    await useGameStore.getState().initializeMultiplayerGame(GAME_ID, WHITE_ID);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ success: true, data: { gameId: null } }), { status: 200 }))
    );
    await useGameStore.getState().offerRematch();
    expect(useGameStore.getState().rematchOfferedBy).toBe('white');

    realtimeHandler!({ new: gameRow({ status: 'completed', winner_id: WHITE_ID, rematch_offered_by: null }) });
    expect(useGameStore.getState().rematchDeclined).toBe(true);
    expect(useGameStore.getState().rematchOfferedBy).toBeNull();
  });

  it('jumps straight to the new game when offering accepts a standing offer', async () => {
    mockGameFetch(gameRow({ status: 'completed', winner_id: WHITE_ID, rematch_offered_by: BLACK_ID }));
    await useGameStore.getState().initializeMultiplayerGame(GAME_ID, WHITE_ID);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ success: true, data: { gameId: 'game-2' } }), { status: 200 }))
    );
    await useGameStore.getState().offerRematch();
    expect(useGameStore.getState().rematchGameId).toBe('game-2');
  });

  it('leaves state alone when a game action fails', async () => {
    mockGameFetch(gameRow({ status: 'completed', winner_id: WHITE_ID, rematch_offered_by: BLACK_ID }));
    await useGameStore.getState().initializeMultiplayerGame(GAME_ID, WHITE_ID);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ success: false, error: 'nope' }), { status: 409 }))
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await useGameStore.getState().declineRematch();
    expect(useGameStore.getState().rematchOfferedBy).toBe('black');
  });

  it('reports its measured round-trip time with each move, for lag compensation', async () => {
    const calls: Array<[string, RequestInit | undefined]> = [];
    let clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push([url, init]);
        if (url.endsWith('/heartbeat')) {
          clock += 140; // the heartbeat's round trip
          return new Response(JSON.stringify({ success: true, data: { status: 'in_progress' } }), { status: 200 });
        }
        if (url.endsWith('/move')) {
          return new Response(JSON.stringify({ success: true, data: {} }), { status: 200 });
        }
        return new Response(JSON.stringify({ game: gameRow() }), { status: 200 });
      })
    );

    await useGameStore.getState().initializeMultiplayerGame(GAME_ID, WHITE_ID);
    await vi.waitFor(() => expect(calls.some(([u]) => u.endsWith('/heartbeat'))).toBe(true));
    await Promise.resolve();

    expect(await useGameStore.getState().makeMove('e2', 'e4')).toBe(true);
    const move = calls.find(([u]) => u.endsWith('/move'))!;
    expect(JSON.parse(String(move[1]!.body))).toEqual({ from: 'e2', to: 'e4', rttMs: 140 });
  });
});
