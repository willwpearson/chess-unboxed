import { describe, expect, it } from 'vitest';
import {
  PRODUCTION_SUPABASE_REF,
  SEED_GAME_IDS,
  SEED_USER_IDS,
  SeedTargetError,
  assertSafeSeedTarget,
  buildStagingSeed,
} from './stagingSeed';
import { loadGameManager } from './gameSession';

const stagingEnv = {
  NEXT_PUBLIC_APP_ENV: 'staging',
  NEXT_PUBLIC_SUPABASE_URL: 'https://stagingref123.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  DATABASE_URL: 'postgresql://postgres:pw@db.stagingref123.supabase.co:5432/postgres',
  STAGING_SEED_PASSWORD: 'a-long-staging-password',
};

describe('assertSafeSeedTarget', () => {
  it('accepts a staging project', () => {
    expect(assertSafeSeedTarget(stagingEnv)).toEqual({
      appEnv: 'staging',
      supabaseHost: 'stagingref123.supabase.co',
      password: 'a-long-staging-password',
    });
  });

  it('accepts a local development target', () => {
    expect(assertSafeSeedTarget({ ...stagingEnv, NEXT_PUBLIC_APP_ENV: 'development' }).appEnv).toBe('development');
  });

  it.each([
    ['production app env', { NEXT_PUBLIC_APP_ENV: 'production' }, /app env is "production"/],
    ['a non-staging preview', { NEXT_PUBLIC_APP_ENV: 'preview' }, /app env is "preview"/],
    ['Vercel production', { NEXT_PUBLIC_APP_ENV: undefined, VERCEL_ENV: 'production' }, /app env is "production"/],
    ['the production Supabase URL', { NEXT_PUBLIC_SUPABASE_URL: `https://${PRODUCTION_SUPABASE_REF}.supabase.co` }, /production project/],
    ['a production DATABASE_URL', { DATABASE_URL: `postgresql://x@db.${PRODUCTION_SUPABASE_REF}.supabase.co/postgres` }, /DATABASE_URL/],
    ['an overridden production ref', { PRODUCTION_SUPABASE_REF: 'stagingref123' }, /production project/],
    ['dev mode', { NEXT_PUBLIC_DEV_MODE: 'true' }, /in-memory/],
    ['a missing Supabase URL', { NEXT_PUBLIC_SUPABASE_URL: undefined }, /required/],
    ['a missing service key', { SUPABASE_SERVICE_ROLE_KEY: undefined }, /required/],
    ['a malformed URL', { NEXT_PUBLIC_SUPABASE_URL: 'not a url' }, /not a URL/],
    ['a short password', { STAGING_SEED_PASSWORD: 'short' }, /at least 12/],
    ['no password', { STAGING_SEED_PASSWORD: undefined }, /at least 12/],
  ])('refuses %s', (_name, overrides, message) => {
    const env = { ...stagingEnv, ...overrides } as Record<string, string | undefined>;
    expect(() => assertSafeSeedTarget(env)).toThrow(SeedTargetError);
    expect(() => assertSafeSeedTarget(env)).toThrow(message);
  });
});

describe('buildStagingSeed', () => {
  const seed = buildStagingSeed('$2a$12$hash', new Date('2026-11-30T12:00:00Z'));

  it('creates three active, non-guest accounts with valid usernames and only the hash', () => {
    expect(seed.users.map((u) => u.username)).toEqual(['staging_alice', 'staging_bob', 'staging_carol']);
    for (const user of seed.users) {
      expect(user.username.length).toBeLessThanOrEqual(20);
      expect(user).toMatchObject({ password_hash: '$2a$12$hash', is_active: true, is_guest: false });
      expect(user.email).toMatch(/@example\.com$/);
    }
  });

  it('uses fixed, distinct UUIDs so re-seeding is idempotent', () => {
    const ids = [...Object.values(SEED_USER_IDS), ...Object.values(SEED_GAME_IDS)];
    expect(new Set(ids).size).toBe(ids.length);
    for (const value of ids) expect(value).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(buildStagingSeed('h').games.map((g) => g.id)).toEqual(seed.games.map((g) => g.id));
  });

  it('seeds games that the server reconstructs exactly as stored', () => {
    for (const game of seed.games) {
      const manager = loadGameManager(game);
      expect(manager.getFEN()).toBe(game.fen);
      expect(manager.getCurrentPlayer()).toBe(game.turn);
    }
  });

  it('includes a wrap move in the game in progress', () => {
    const game = seed.games.find((g) => g.id === SEED_GAME_IDS.inProgress)!;
    expect(game.status).toBe('in_progress');
    const last = game.moves[game.moves.length - 1];
    expect(last).toMatchObject({ from: 'h3', to: 'b3', isWraparound: true, san: 'Rb3' });
  });

  it('ends the ranked game in checkmate with ratings matching the recorded changes', () => {
    const game = seed.games.find((g) => g.id === SEED_GAME_IDS.rankedFinished)!;
    expect(game.moves[game.moves.length - 1]).toMatchObject({ san: 'Qxf7#', isCheckmate: true });
    expect(game.winner_id).toBe(SEED_USER_IDS.carol);
    const carol = seed.ratings.find((r) => r.user_id === SEED_USER_IDS.carol)!;
    const bob = seed.ratings.find((r) => r.user_id === SEED_USER_IDS.bob)!;
    expect(carol.rating).toBe(1200 + game.rating_change_white!);
    expect(bob.rating).toBe(1200 + game.rating_change_black!);
    expect(game.rating_change_white).toBeGreaterThan(0);
    expect(game.rating_change_black).toBeLessThan(0);
  });
});
