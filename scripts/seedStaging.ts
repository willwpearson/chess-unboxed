import bcrypt from 'bcryptjs';
import { assertSafeSeedTarget, buildStagingSeed, SEED_USERNAMES, SeedTargetError } from '../src/lib/server/stagingSeed';
import { validatedPuzzleRows } from '../src/lib/server/puzzleSeed';

// Seeds (or resets) the staging Supabase project with test accounts, games
// and puzzles. See docs/STAGING.md.
//
//   npx tsx --env-file=.env.staging.local scripts/seedStaging.ts --confirm
//
// Refuses to run against production (see assertSafeSeedTarget). Idempotent:
// rows are upserted by fixed id / natural key, so re-running resets the
// seeded rows and leaves everything else alone.

async function main() {
  const target = assertSafeSeedTarget(process.env);
  console.log(`Target: ${target.supabaseHost} (app env: ${target.appEnv})`);

  if (!process.argv.includes('--confirm')) {
    console.log('Dry run. Re-run with --confirm to write.');
    return;
  }

  // Imported only after the guard passes: this module connects on import.
  const { supabaseAdmin } = await import('../src/lib/supabase');

  const passwordHash = await bcrypt.hash(target.password, 12);
  const { users, games, ratings } = buildStagingSeed(passwordHash);
  const puzzles = validatedPuzzleRows();

  const steps: [string, () => Promise<{ error: { message: string } | null }>][] = [
    ['users', () => supabaseAdmin.from('users').upsert(users, { onConflict: 'id' })],
    ['user_ratings', () => supabaseAdmin.from('user_ratings').upsert(ratings, { onConflict: 'user_id,time_control' })],
    ['games', () => supabaseAdmin.from('games').upsert(games, { onConflict: 'id' })],
    ['puzzles', () => supabaseAdmin.from('puzzles').upsert(puzzles, { onConflict: 'slug' })],
  ];
  for (const [table, run] of steps) {
    const { error } = await run();
    if (error) throw new Error(`Seeding ${table} failed: ${error.message}`);
    console.log(`  ✓ ${table}`);
  }

  console.log(`Done. Log in as ${Object.values(SEED_USERNAMES).join(', ')} with STAGING_SEED_PASSWORD.`);
}

main().catch((err) => {
  console.error(err instanceof SeedTargetError ? `✗ ${err.message}` : err);
  process.exit(1);
});
