import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MoveHistory } from './MoveHistory';
import type { ChessMove } from '@/types/game';

function move(from: string, to: string, extra: Partial<ChessMove> = {}): ChessMove {
  return { from, to, piece: { type: 'pawn', color: 'white' }, timestamp: 0, ...extra } as ChessMove;
}

const info = { white: 'Alice', black: 'Bob', result: '*' as const };

describe('MoveHistory', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the empty state with no moves', () => {
    render(<MoveHistory moves={[]} isWraparoundMode />);
    expect(screen.getByText('No moves yet')).toBeInTheDocument();
  });

  it('shows wrap SAN from replaying the game, not the stored move data', () => {
    // The stored piece type is deliberately wrong: notation must come from the replay.
    const moves = [move('e2', 'e4'), move('e7', 'e5'), move('g1', 'f3')];
    render(<MoveHistory moves={moves} isWraparoundMode />);
    expect(screen.getByText('e4')).toBeInTheDocument();
    expect(screen.getByText('e5')).toBeInTheDocument();
    expect(screen.getByText('Nf3')).toBeInTheDocument();
  });

  it('disambiguates using the game start position', () => {
    const fen = '4k3/8/8/8/8/7K/8/R1R5 w - - 0 1';
    render(<MoveHistory moves={[move('a1', 'h1')]} isWraparoundMode startFen={fen} />);
    expect(screen.getByText('Rah1')).toBeInTheDocument();
  });

  it('falls back to stored SAN when the moves do not replay', () => {
    render(<MoveHistory moves={[move('e2', 'e5', { san: 'stored' })]} isWraparoundMode gameInfo={info} />);
    expect(screen.getByText('stored')).toBeInTheDocument();
    // Can't build a valid PGN from moves that don't replay.
    expect(screen.queryByRole('button', { name: 'Export PGN' })).not.toBeInTheDocument();
  });

  it('only offers export when game info is given', () => {
    const { rerender } = render(<MoveHistory moves={[move('e2', 'e4')]} isWraparoundMode />);
    expect(screen.queryByRole('button', { name: 'Export PGN' })).not.toBeInTheDocument();
    rerender(<MoveHistory moves={[move('e2', 'e4')]} isWraparoundMode gameInfo={info} />);
    expect(screen.getByRole('button', { name: 'Export PGN' })).toBeInTheDocument();
  });

  it('downloads a Chess Unboxed PGN', async () => {
    let blob: Blob | undefined;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      blob = b as Blob;
      return 'blob:pgn';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(<MoveHistory moves={[move('e2', 'e4'), move('e7', 'e5')]} isWraparoundMode gameInfo={info} />);
    await userEvent.click(screen.getByRole('button', { name: 'Export PGN' }));

    expect(click).toHaveBeenCalledTimes(1);
    const text = await blob!.text();
    expect(text).toContain('[White "Alice"]');
    expect(text).toContain('[Variant "Chess Unboxed"]');
    expect(text).toContain('1. e4 e5 *');
  });
});
