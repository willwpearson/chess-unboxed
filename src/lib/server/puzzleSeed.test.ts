import { describe, expect, it } from 'vitest';
import { PuzzleSeedError, validatedPuzzleRows } from './puzzleSeed';
import { puzzlesSeed } from '@/data/puzzles.seed';

describe('validatedPuzzleRows', () => {
  it('maps every seed puzzle to an active puzzles row', () => {
    const rows = validatedPuzzleRows();
    expect(rows).toHaveLength(puzzlesSeed.length);
    expect(rows[0]).toMatchObject({
      slug: puzzlesSeed[0].slug,
      starting_fen: puzzlesSeed[0].startingFen,
      solution_moves: puzzlesSeed[0].solutionMoves,
      active: true,
    });
  });

  it('refuses the whole batch if any puzzle fails validation', () => {
    const broken = { ...puzzlesSeed[0], slug: 'broken', solutionMoves: [{ from: 'a1', to: 'a1' }] };
    expect(() => validatedPuzzleRows([puzzlesSeed[0], broken] as typeof puzzlesSeed)).toThrow(PuzzleSeedError);
    expect(() => validatedPuzzleRows([broken] as typeof puzzlesSeed)).toThrow(/broken/);
  });
});
