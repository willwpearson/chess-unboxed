import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GameHistoryList } from './GameHistoryList';
import type { GameHistoryEntry } from '@/lib/gameHistory';

const entry = (o: Partial<GameHistoryEntry> = {}): GameHistoryEntry => ({
  id: 'g1',
  created_at: '2026-12-01T00:00:00.000Z',
  ended_at: null,
  mode: 'ranked',
  time_control: 'blitz',
  initial_time_sec: 300,
  increment_sec: 3,
  color: 'white',
  opponent: { id: 'b', username: 'bob', display_name: 'Bob' },
  outcome: 'win',
  rating_change: 8,
  move_count: 41,
  ...o,
});

const page = (games: GameHistoryEntry[], nextCursor: string | null = null, hidden = false) =>
  new Response(JSON.stringify({ success: true, data: { games, nextCursor, hidden } }), { status: 200 });

describe('GameHistoryList', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  it('lists games linking to their replays', async () => {
    vi.mocked(fetch).mockResolvedValue(page([entry(), entry({ id: 'g2', outcome: 'loss', opponent: null, mode: 'bot', rating_change: null })]));
    render(<GameHistoryList username="alice" />);

    const links = await screen.findAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/game/g1/replay', '/game/g2/replay']);
    expect(within(links[0]).getByText('Won')).toBeInTheDocument();
    expect(within(links[0]).getByText('vs Bob')).toBeInTheDocument();
    expect(within(links[0]).getByText(/Ranked · 5\+3/)).toBeInTheDocument();
    expect(within(links[0]).getByText('21 moves')).toBeInTheDocument();
    expect(within(links[0]).getByText('+8')).toBeInTheDocument();
    expect(within(links[1]).getByText('Lost')).toBeInTheDocument();
    expect(within(links[1]).getByText('vs Bot')).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith('/api/users/profile/alice/games', expect.anything());
  });

  it('loads more with the cursor and appends', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(page([entry()], '2026-12-01T00:00:00.000Z'))
      .mockResolvedValueOnce(page([entry({ id: 'g2' })]));
    render(<GameHistoryList username="alice" />);

    await userEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findAllByRole('link')).toHaveLength(2);
    expect(fetch).toHaveBeenLastCalledWith(
      '/api/users/profile/alice/games?before=2026-12-01T00%3A00%3A00.000Z',
      expect.anything()
    );
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('says when there are no games, or they are private', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(page([]));
    const { unmount } = render(<GameHistoryList username="alice" />);
    expect(await screen.findByText(/no finished games/i)).toBeInTheDocument();
    unmount();

    vi.mocked(fetch).mockResolvedValueOnce(page([], null, true));
    render(<GameHistoryList username="alice" />);
    expect(await screen.findByText(/games are private/i)).toBeInTheDocument();
  });

  it('shows an error with a retry', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: false, error: 'boom' }), { status: 500 }))
      .mockResolvedValueOnce(page([entry()]));
    render(<GameHistoryList username="alice" />);

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not load games/i);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findAllByRole('link')).toHaveLength(1);
  });
});
