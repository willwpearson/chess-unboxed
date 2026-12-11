import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { GameInfo } from './GameInfo';
import { createGame, createHumanPlayer } from '@/lib/gameManager';

const game = () =>
  createGame({
    mode: 'casual',
    variant: 'unboxed',
    players: { white: createHumanPlayer('Alice', 'white'), black: createHumanPlayer('Bob', 'black') },
  }).getGameState();

describe('GameInfo clocks', () => {
  it('shows both clocks when there is a time control', () => {
    render(<GameInfo game={game()} timeControl={{ initialTime: 300, increment: 0 }} whiteTimeRemaining={185} blackTimeRemaining={7} />);
    expect(screen.getByText('3:05')).toBeInTheDocument();
    expect(screen.getByText('0:07').parentElement).toHaveClass('text-status-danger');
  });

  it('shows no clocks for an untimed game', () => {
    render(<GameInfo game={game()} />);
    expect(screen.queryByText(/^\d+:\d\d$/)).not.toBeInTheDocument();
  });
});
