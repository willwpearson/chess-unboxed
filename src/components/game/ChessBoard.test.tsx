import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ChessBoard } from './ChessBoard';
import { useGameStore } from '@/store/gameStore';
import type { Square } from '@/types/game';

describe('ChessBoard action buttons', () => {
  it('renders Draw and Resign but no Clear button', () => {
    render(
      <ChessBoard
        onMove={vi.fn()}
        onOfferDraw={vi.fn()}
        onResign={vi.fn()}
        currentPlayer="white"
        isPlayerTurn
        showActionButtons
      />
    );

    expect(screen.getByText('Draw')).toBeInTheDocument();
    expect(screen.getByText('Resign')).toBeInTheDocument();
    expect(screen.queryByText('Clear')).not.toBeInTheDocument();
  });

  it('renders nothing in the action row when showActionButtons is false', () => {
    render(
      <ChessBoard
        onMove={vi.fn()}
        onOfferDraw={vi.fn()}
        onResign={vi.fn()}
        currentPlayer="white"
        isPlayerTurn
        showActionButtons={false}
      />
    );

    expect(screen.queryByText('Draw')).not.toBeInTheDocument();
    expect(screen.queryByText('Resign')).not.toBeInTheDocument();
  });
});

describe('ChessBoard check indicator', () => {
  it('highlights the king in check but not other squares', () => {
    render(
      <ChessBoard
        fen="4k3/8/8/8/8/8/8/K3Q3 b - - 0 1"
        gameVariant="unboxed"
        onMove={vi.fn()}
        currentPlayer="black"
        isPlayerTurn
        showActionButtons={false}
        showTurnIndicator={false}
      />
    );

    expect(document.querySelector('[data-square="e8"]')).toHaveClass('check');
    expect(document.querySelector('[data-square="a1"]')).not.toHaveClass('check');
    expect(document.querySelector('[data-square="e1"]')).not.toHaveClass('check');
  });

  it('does not highlight any square when no king is in check', () => {
    render(
      <ChessBoard
        onMove={vi.fn()}
        currentPlayer="white"
        isPlayerTurn
        showActionButtons={false}
        showTurnIndicator={false}
      />
    );

    expect(document.querySelector('.chess-square.check')).not.toBeInTheDocument();
  });

  it('keeps the king highlighted on checkmate', () => {
    render(
      <ChessBoard
        fen="rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3"
        gameVariant="unboxed"
        onMove={vi.fn()}
        currentPlayer="white"
        isPlayerTurn={false}
        showActionButtons={false}
        showTurnIndicator={false}
      />
    );

    expect(document.querySelector('[data-square="e1"]')).toHaveClass('check');
  });
});

describe('ChessBoard wraparound portal', () => {
  it('renders a reduced, symmetric set of particles for unboxed games', () => {
    render(
      <ChessBoard
        onMove={vi.fn()}
        currentPlayer="white"
        isPlayerTurn
        gameVariant="unboxed"
        showActionButtons={false}
        showTurnIndicator={false}
      />
    );

    const particles = document.querySelectorAll('[data-testid="portal-particle"]');
    // 2 portals x (6 primary + 3 secondary) particles
    expect(particles.length).toBe(18);
  });
});

describe('ChessBoard legalMoves and orientation props', () => {
  beforeEach(() => {
    useGameStore.getState().setSelectedSquare(null);
    useGameStore.getState().setPossibleMoves([]);
  });

  const squares = () =>
    Array.from(document.querySelectorAll('[data-square]')).map((el) => el.getAttribute('data-square'));

  it('uses the legalMoves prop instead of the game store', async () => {
    const legalMoves = vi.fn(() => ['h3', 'b3'] as Square[]);
    const onMove = vi.fn();
    render(
      <ChessBoard
        fen="4k3/8/8/8/8/8/8/N3K3 w - - 0 1"
        gameVariant="unboxed"
        onMove={onMove}
        legalMoves={legalMoves}
        currentPlayer="white"
        isPlayerTurn
        showActionButtons={false}
        showTurnIndicator={false}
      />
    );

    await userEvent.click(document.querySelector('[data-square="a1"]')!);
    expect(legalMoves).toHaveBeenCalledWith('a1');
    expect(useGameStore.getState().ui.possibleMoves).toEqual(['h3', 'b3']);

    await userEvent.click(document.querySelector('[data-square="h3"]')!);
    expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ from: 'a1', to: 'h3' }));
  });

  it('renders white at the bottom by default and black at the bottom when flipped', () => {
    const { rerender } = render(
      <ChessBoard onMove={vi.fn()} currentPlayer="white" isPlayerTurn showActionButtons={false} showTurnIndicator={false} />
    );
    expect(squares()[0]).toBe('a8');
    expect(squares()[63]).toBe('h1');

    rerender(
      <ChessBoard
        onMove={vi.fn()}
        currentPlayer="white"
        isPlayerTurn
        orientation="black"
        showActionButtons={false}
        showTurnIndicator={false}
      />
    );
    expect(squares()[0]).toBe('h1');
    expect(squares()[63]).toBe('a8');
  });
});
