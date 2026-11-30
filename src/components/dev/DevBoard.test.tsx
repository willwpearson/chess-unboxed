import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DevBoard } from './DevBoard';
import { useGameStore } from '@/store/gameStore';
import { STARTING_FEN } from '@/lib/wrapBoard';
import { presetFen } from '@/lib/wrapPresets';

const currentFen = () => (screen.getByLabelText('Current FEN') as HTMLInputElement).value;
const clickSquare = (sq: string) => userEvent.click(document.querySelector(`[data-square="${sq}"]`)!);

describe('DevBoard', () => {
  beforeEach(() => {
    useGameStore.getState().setSelectedSquare(null);
    useGameStore.getState().setPossibleMoves([]);
  });

  it('starts from the standard position', () => {
    render(<DevBoard />);
    expect(currentFen()).toBe(STARTING_FEN);
    expect(screen.getByTestId('dev-status')).toHaveTextContent('White to move');
  });

  it('preloads a valid ?fen=', () => {
    render(<DevBoard initialFen={presetFen('check-round-back')} />);
    expect(currentFen()).toBe(presetFen('check-round-back'));
    expect(screen.getByTestId('dev-status')).toHaveTextContent('White to move — in check');
  });

  it('ignores an invalid ?fen= with a visible error', () => {
    render(<DevBoard initialFen="<script>nope</script>" />);
    expect(currentFen()).toBe(STARTING_FEN);
    expect(screen.getByRole('alert')).toHaveTextContent('?fen= ignored');
  });

  it('loads a preset and shows its hint', async () => {
    render(<DevBoard />);
    await userEvent.selectOptions(screen.getByLabelText('Preset'), 'wrap-stalemate');
    expect(currentFen()).toBe(presetFen('wrap-stalemate'));
    expect(screen.getByText(/a1 \(the wrapped escape\)/)).toBeInTheDocument();
    expect(screen.getByTestId('dev-status')).toHaveTextContent('Draw (stalemate)');
  });

  it('shows FEN errors inline and keeps the current position', async () => {
    render(<DevBoard />);
    const input = screen.getByLabelText('FEN');
    await userEvent.clear(input);
    await userEvent.type(input, '8/8/8 w - - 0 1');
    await userEvent.click(screen.getByRole('button', { name: 'Load FEN' }));
    expect(screen.getByRole('alert')).toHaveTextContent('8 ranks');
    expect(currentFen()).toBe(STARTING_FEN);
  });

  it('plays both sides by clicking, then undoes and resets', async () => {
    render(<DevBoard initialFen={presetFen('ep-edge')} />);
    await clickSquare('a7');
    await clickSquare('a5');
    await clickSquare('h5');
    await clickSquare('a6');

    const last = screen.getByTestId('dev-last-move');
    expect(last).toHaveTextContent('hxa6');
    expect(last).toHaveTextContent('wrapped');
    expect(last).toHaveTextContent('h5 → a6');
    expect(currentFen()).toBe('4k3/8/P7/8/8/8/8/4K3 b - - 0 2');

    await userEvent.click(screen.getByRole('button', { name: /Undo/ }));
    expect(currentFen()).toBe('4k3/8/8/p6P/8/8/8/4K3 w - a6 0 2');
    await userEvent.click(screen.getByRole('button', { name: /Reset/ }));
    expect(currentFen()).toBe(presetFen('ep-edge'));
    expect(screen.getByRole('button', { name: /Undo/ })).toBeDisabled();
  });

  it('loads a PGN into the move list', async () => {
    render(<DevBoard />);
    await userEvent.type(screen.getByLabelText('PGN'), '1. e4 e5 2. Nf3');
    await userEvent.click(screen.getByRole('button', { name: 'Load PGN' }));
    const moves = screen.getByText('Moves').closest('div.w-full')! as HTMLElement;
    expect(within(moves).getByText('Nf3')).toBeInTheDocument();
    expect(screen.getByTestId('dev-status')).toHaveTextContent('Black to move');
  });

  it('reports PGN errors with the ply', async () => {
    render(<DevBoard />);
    await userEvent.type(screen.getByLabelText('PGN'), '1. e4 e5 2. Ke3');
    await userEvent.click(screen.getByRole('button', { name: 'Load PGN' }));
    expect(screen.getByRole('alert')).toHaveTextContent('2. Illegal move "Ke3"');
  });

  it('flips the board', async () => {
    render(<DevBoard />);
    const first = () => document.querySelector('[data-square]')!.getAttribute('data-square');
    expect(first()).toBe('a8');
    await userEvent.click(screen.getByRole('button', { name: /Flip/ }));
    expect(first()).toBe('h1');
  });
});
