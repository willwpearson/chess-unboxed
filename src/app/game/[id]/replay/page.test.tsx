import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import GameReplayPage from './page';

vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'g1' }) }));
vi.mock('@/components/layout/Header', () => ({ Header: () => null }));
// The board is covered by its own tests; here we only need to see which position it was given.
vi.mock('@/components/game/ChessBoard', () => ({
  ChessBoard: ({ position, orientation }: any) => (
    <div data-testid="board" data-orientation={orientation}>
      {position.e4 ? 'e4-occupied' : 'e4-empty'} {position.e5 ? 'e5-occupied' : 'e5-empty'}
    </div>
  ),
}));

const GAME = {
  id: 'g1',
  created_at: '2026-12-01T00:00:00.000Z',
  ended_at: '2026-12-01T00:10:00.000Z',
  mode: 'ranked',
  status: 'completed',
  white_player_id: 'w',
  black_player_id: 'b',
  winner_id: 'b',
  moves: [
    { from: 'e2', to: 'e4', piece: { type: 'pawn', color: 'white' }, timestamp: 1 },
    { from: 'e7', to: 'e5', piece: { type: 'pawn', color: 'black' }, timestamp: 2 },
  ],
  initial_time_sec: 300,
  increment_sec: 0,
};

const PLAYERS = {
  w: { id: 'w', username: 'alice', display_name: 'Alice' },
  b: { id: 'b', username: 'bob', display_name: 'Bob' },
};

async function renderPage() {
  await act(async () => {
    render(<GameReplayPage />);
  });
}

describe('GameReplayPage', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  it('opens on the final position with players and result, and steps back through the game', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ game: GAME, players: PLAYERS }), { status: 200 }));
    await renderPage();

    expect(await screen.findByText('e4-occupied e5-occupied')).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith('/api/games?id=g1');
    expect(screen.getByRole('link', { name: 'Alice' })).toHaveAttribute('href', '/profile/alice');
    expect(screen.getByRole('link', { name: 'Bob' })).toHaveAttribute('href', '/profile/bob');
    expect(screen.getByTestId('replay-result')).toHaveTextContent('Black won');

    await userEvent.click(screen.getByRole('button', { name: 'Previous move' }));
    expect(screen.getByTestId('board')).toHaveTextContent('e4-occupied e5-empty');
    await userEvent.click(screen.getByRole('button', { name: 'First move' }));
    expect(screen.getByTestId('board')).toHaveTextContent('e4-empty e5-empty');

    await userEvent.click(screen.getByRole('button', { name: 'Flip board' }));
    expect(screen.getByTestId('board')).toHaveAttribute('data-orientation', 'black');
  });

  it('jumps to a move clicked in the move list', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ game: GAME, players: PLAYERS }), { status: 200 }));
    await renderPage();
    await screen.findByTestId('board');

    await userEvent.click(screen.getByRole('button', { name: 'First move' }));
    await userEvent.click(screen.getByText('e4'));
    expect(screen.getByTestId('board')).toHaveTextContent('e4-occupied e5-empty');
  });

  it('shows not found for an unknown game', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ error: 'Game not found' }), { status: 404 }));
    await renderPage();
    expect(await screen.findByText('Game not found', { selector: 'h1' })).toBeInTheDocument();
  });

  it("explains a game whose moves don't replay", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = { ...GAME, moves: [{ from: 'e2', to: 'e5', piece: { type: 'pawn', color: 'white' }, timestamp: 1 }] };
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ game: broken, players: {} }), { status: 200 }));
    await renderPage();
    expect(await screen.findByText(/can.t replay this game/i)).toBeInTheDocument();
  });
});
