import { validatePuzzleSolution } from '@/lib/puzzleValidation';
import { puzzlesSeed } from '@/data/puzzles.seed';

export class PuzzleSeedError extends Error {}

/**
 * `puzzles` rows for every seed puzzle, after replaying each solution through
 * the same GameManager the attempt route uses. Throws on the first invalid
 * puzzle, so a run never seeds partially broken data. Shared by
 * scripts/seedPuzzles.ts and scripts/seedStaging.ts.
 */
export function validatedPuzzleRows(puzzles = puzzlesSeed) {
  for (const puzzle of puzzles) {
    const result = validatePuzzleSolution(puzzle);
    if (!result.valid) throw new PuzzleSeedError(`Puzzle ${puzzle.slug} failed validation: ${result.error}`);
  }
  return puzzles.map((p) => ({
    slug: p.slug,
    starting_fen: p.startingFen,
    side_to_move: p.sideToMove,
    solution_moves: p.solutionMoves,
    is_wraparound_mode: p.isWraparoundMode,
    rating: p.rating,
    themes: p.themes,
    active: true,
  }));
}
