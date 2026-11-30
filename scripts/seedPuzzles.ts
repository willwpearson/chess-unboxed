import { supabaseAdmin } from '../src/lib/supabase';
import { validatedPuzzleRows } from '../src/lib/server/puzzleSeed';

// Run with: npm run db:seed-puzzles
//
// Every puzzle is self-validated (replayed through the same GameManager the
// runtime attempt route uses) before anything is written — this fails the
// whole run rather than seeding partially-broken data. Upserts by `slug` so
// re-running after editing a puzzle in puzzles.seed.ts is safe and
// idempotent.

async function main() {
  const rows = validatedPuzzleRows();
  console.log(`Validated ${rows.length} puzzle(s). Upserting...`);

  const { error } = await supabaseAdmin.from('puzzles').upsert(rows, { onConflict: 'slug' });
  if (error) {
    console.error('Failed to upsert puzzles:', error.message);
    process.exit(1);
  }

  console.log(`Seeded ${rows.length} puzzle(s).`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
