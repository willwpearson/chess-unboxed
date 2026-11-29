import { describe, expect, it } from 'vitest';
import { validatePuzzleSolution } from '@/lib/puzzleValidation';
import { puzzlesSeed } from './puzzles.seed';

// Guards the hand-authored puzzle set against rule changes: every seeded
// solution must still replay legally and end in mate under the current
// engine (the same check scripts/seedPuzzles.ts runs before writing to the DB).
describe('puzzles.seed', () => {
  it.each(puzzlesSeed.map((p) => [p.slug, p] as const))('%s is still a valid puzzle', (_slug, puzzle) => {
    const result = validatePuzzleSolution(puzzle);
    expect(result.error).toBeUndefined();
    expect(result.valid).toBe(true);
  });

  it('has unique slugs', () => {
    const slugs = puzzlesSeed.map((p) => p.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});
