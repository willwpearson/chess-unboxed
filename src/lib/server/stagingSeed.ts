/**
 * Seed data for the staging Supabase project (scripts/seedStaging.ts):
 * three test accounts, a game in progress (with a wrap move) and a finished
 * ranked game with matching ratings. Fixed ids make the seed idempotent —
 * re-running it resets these rows to their initial state without touching
 * anything else.
 *
 * assertSafeSeedTarget() is the guard that keeps this away from production.
 */

import { WraparoundChessEngine } from '@/lib/chessEngine';
import { computeRatingDelta } from '@/lib/elo';
import { resolveAppEnv } from '@/lib/appEnv';
import type { ChessMove, PieceColor, Square } from '@/types/game';

/** The production Supabase project ref (public: it's in .env.example). */
export const PRODUCTION_SUPABASE_REF = 'pyncrtqwvkadrlqpdklx';
export const MIN_SEED_PASSWORD_LENGTH = 12;

export class SeedTargetError extends Error {}

export interface SeedTarget {
  appEnv: 'staging' | 'development';
  supabaseHost: string;
  password: string;
}

/**
 * Throws SeedTargetError unless the environment is clearly a non-production
 * Supabase project: app env staging/development, not dev mode (in-memory
 * db), a Supabase URL that isn't the production project, no production
 * DATABASE_URL, and a seed password of at least 12 characters (staging is
 * publicly reachable, so the test accounts mustn't have a guessable one).
 */
export function assertSafeSeedTarget(env: Record<string, string | undefined>): SeedTarget {
  const appEnv = resolveAppEnv(env);
  if (appEnv !== 'staging' && appEnv !== 'development') {
    throw new SeedTargetError(`Refusing to seed: app env is "${appEnv}" (set NEXT_PUBLIC_APP_ENV=staging)`);
  }
  if (env.NEXT_PUBLIC_DEV_MODE === 'true') {
    throw new SeedTargetError('Refusing to seed: NEXT_PUBLIC_DEV_MODE=true uses the in-memory dev db');
  }

  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new SeedTargetError('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
  }
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    throw new SeedTargetError(`NEXT_PUBLIC_SUPABASE_URL is not a URL: ${url}`);
  }
  const prodRef = env.PRODUCTION_SUPABASE_REF || PRODUCTION_SUPABASE_REF;
  if (host === prodRef || host.startsWith(`${prodRef}.`)) {
    throw new SeedTargetError('Refusing to seed: NEXT_PUBLIC_SUPABASE_URL is the production project');
  }
  if (env.DATABASE_URL?.includes(prodRef)) {
    throw new SeedTargetError('Refusing to seed: DATABASE_URL points at the production project');
  }

  const password = env.STAGING_SEED_PASSWORD ?? '';
  if (password.length < MIN_SEED_PASSWORD_LENGTH) {
    throw new SeedTargetError(`STAGING_SEED_PASSWORD must be at least ${MIN_SEED_PASSWORD_LENGTH} characters`);
  }
  return { appEnv, supabaseHost: host, password };
}

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

const id = (suffix: string) => `00000000-0000-4000-8000-${suffix.padStart(12, '0')}`;

export const SEED_USER_IDS = { alice: id('a11ce'), bob: id('b0b'), carol: id('ca401') } as const;
export const SEED_GAME_IDS = { inProgress: id('9a3e1'), rankedFinished: id('9a3e2') } as const;

export const SEED_USERNAMES = {
  alice: 'staging_alice',
  bob: 'staging_bob',
  carol: 'staging_carol',
} as const;

/** Replays moves through the real engine so seeded games are always legal. */
function playMoves(moves: [Square, Square][]): { moves: ChessMove[]; fen: string; turn: PieceColor } {
  const engine = new WraparoundChessEngine(undefined, true);
  const played = moves.map(([from, to]) => {
    const move = engine.makeMove(from, to);
    if (!move) throw new Error(`Seed move ${from}-${to} is illegal`);
    return move;
  });
  return { moves: played, fen: engine.fen(), turn: engine.turn() };
}

export function buildStagingSeed(passwordHash: string, now: Date = new Date()) {
  const iso = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000).toISOString();

  const users = (Object.keys(SEED_USER_IDS) as (keyof typeof SEED_USER_IDS)[]).map((key) => ({
    id: SEED_USER_IDS[key],
    username: SEED_USERNAMES[key],
    display_name: `${key[0].toUpperCase()}${key.slice(1)} (staging)`,
    email: `${SEED_USERNAMES[key]}@example.com`,
    password_hash: passwordHash,
    is_active: true,
    is_guest: false,
    is_verified: true,
  }));

  // 5. Rb3 goes h3 → a3 → b3: the rook crosses the a/h seam.
  const inProgress = playMoves([
    ['e2', 'e4'], ['e7', 'e5'], ['g1', 'f3'], ['b8', 'c6'], ['h2', 'h4'], ['a7', 'a5'], ['h1', 'h3'], ['a8', 'a6'], ['h3', 'b3'],
  ]);

  // Carol (white) mates Bob in four: 1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#.
  const finished = playMoves([
    ['e2', 'e4'], ['e7', 'e5'], ['f1', 'c4'], ['b8', 'c6'], ['d1', 'h5'], ['g8', 'f6'], ['h5', 'f7'],
  ]);

  const start = 1200;
  const carolDelta = computeRatingDelta(start, 0, start, 1);
  const bobDelta = computeRatingDelta(start, 0, start, 0);

  const games = [
    {
      id: SEED_GAME_IDS.inProgress,
      mode: 'casual',
      variant: 'unboxed',
      status: 'in_progress',
      white_player_id: SEED_USER_IDS.alice,
      black_player_id: SEED_USER_IDS.bob,
      winner_id: null,
      moves: inProgress.moves,
      fen: inProgress.fen,
      turn: inProgress.turn,
      time_control: null,
      initial_time_sec: null,
      increment_sec: null,
      created_at: iso(30),
      last_move_at: iso(1),
      ended_at: null,
    },
    {
      id: SEED_GAME_IDS.rankedFinished,
      mode: 'ranked',
      variant: 'unboxed',
      status: 'completed',
      white_player_id: SEED_USER_IDS.carol,
      black_player_id: SEED_USER_IDS.bob,
      winner_id: SEED_USER_IDS.carol,
      moves: finished.moves,
      fen: finished.fen,
      turn: finished.turn,
      time_control: 'blitz',
      initial_time_sec: 180,
      increment_sec: 2,
      rating_change_white: carolDelta,
      rating_change_black: bobDelta,
      created_at: iso(120),
      last_move_at: iso(115),
      ended_at: iso(115),
    },
  ];

  const ratings = [
    { user_id: SEED_USER_IDS.carol, time_control: 'blitz', rating: start + carolDelta, peak_rating: start + carolDelta, games_played: 1, wins: 1, losses: 0, draws: 0 },
    { user_id: SEED_USER_IDS.bob, time_control: 'blitz', rating: start + bobDelta, peak_rating: start, games_played: 1, wins: 0, losses: 1, draws: 0 },
  ];

  return { users, games, ratings };
}
