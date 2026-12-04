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
});
