import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FriendsPanel } from './FriendsPanel';
import type { FriendsApi } from '@/hooks/useFriends';

const u = (id: string) => ({ id, username: id, display_name: id.toUpperCase(), avatar_url: null, current_rating: 1250 });

function makeApi(o: Partial<FriendsApi> = {}): FriendsApi {
  return {
    friends: [],
    incoming: [],
    outgoing: [],
    challenges: [],
    loading: false,
    error: null,
    refresh: vi.fn(),
    sendRequest: vi.fn(async () => ({ ok: true as const, data: { status: 'pending' as const } })),
    accept: vi.fn(async () => ({ ok: true as const })),
    remove: vi.fn(async () => ({ ok: true as const })),
    acceptChallenge: vi.fn(async () => ({ ok: true as const, data: { gameId: 'g1' } })),
    declineChallenge: vi.fn(async () => ({ ok: true as const })),
    ...o,
  } as FriendsApi;
}

describe('FriendsPanel', () => {
  it('lists friends with status, profile links and a challenge link', () => {
    render(
      <FriendsPanel
        api={makeApi({
          friends: [
            { friendshipId: 'f1', presence: 'online', user: u('ann') },
            { friendshipId: 'f2', presence: 'in_game', user: u('gus') },
          ],
        })}
        onGameStart={vi.fn()}
      />
    );
    expect(screen.getByRole('link', { name: 'ANN' })).toHaveAttribute('href', '/profile/ann');
    expect(screen.getByText(/Online · 1250/)).toBeInTheDocument();
    expect(screen.getByText(/In a game · 1250/)).toBeInTheDocument();
    const challenges = screen.getAllByRole('link', { name: /challenge/i });
    expect(challenges[0]).toHaveAttribute('href', '/play/unboxed/private?friend=ann');
  });

  it('sends a request and reports the result', async () => {
    const api = makeApi();
    render(<FriendsPanel api={api} onGameStart={vi.fn()} />);
    await userEvent.type(screen.getByLabelText(/add a friend/i), 'bob');
    await userEvent.click(screen.getByRole('button', { name: /add/i }));
    expect(api.sendRequest).toHaveBeenCalledWith('bob');
    expect(await screen.findByRole('status')).toHaveTextContent('Friend request sent to bob.');
    expect(screen.getByLabelText(/add a friend/i)).toHaveValue('');
  });

  it('says when a request made you friends, and shows errors', async () => {
    const api = makeApi({
      sendRequest: vi
        .fn()
        .mockResolvedValueOnce({ ok: true, data: { status: 'accepted' } })
        .mockResolvedValueOnce({ ok: false, error: 'No player with that username' }),
    });
    render(<FriendsPanel api={api} onGameStart={vi.fn()} />);
    const input = screen.getByLabelText(/add a friend/i);
    await userEvent.type(input, 'bob{enter}');
    expect(await screen.findByRole('status')).toHaveTextContent('You and bob are now friends.');
    await userEvent.type(input, 'ghost{enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('No player with that username');
  });

  it('accepts and declines incoming requests, and cancels sent ones', async () => {
    const api = makeApi({
      incoming: [{ friendshipId: 'in1', user: u('ian'), created_at: 'x' }],
      outgoing: [{ friendshipId: 'out1', user: u('pat'), created_at: 'x' }],
    });
    render(<FriendsPanel api={api} onGameStart={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: /accept/i }));
    await userEvent.click(screen.getByRole('button', { name: 'Decline' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.accept).toHaveBeenCalledWith('in1');
    expect(vi.mocked(api.remove).mock.calls).toEqual([['in1'], ['out1']]);
  });

  it('asks before removing a friend', async () => {
    const api = makeApi({ friends: [{ friendshipId: 'f1', presence: 'offline', user: u('ann') }] });
    render(<FriendsPanel api={api} onGameStart={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove ANN' }));
    expect(api.remove).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Keep' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove ANN' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(api.remove).toHaveBeenCalledWith('f1');
  });

  it('plays or declines a challenge', async () => {
    const onGameStart = vi.fn();
    const api = makeApi({
      challenges: [{ lobbyId: 'l1', inviteCode: 'ABC123', from: u('gus'), initial_time_sec: 300, increment_sec: 3, expires_at: 'x' }],
    });
    render(<FriendsPanel api={api} onGameStart={onGameStart} />);
    const row = screen.getByText(/challenged you · 5\+3/).closest('li')!;
    await userEvent.click(within(row).getByRole('button', { name: 'Play' }));
    expect(api.acceptChallenge).toHaveBeenCalledWith('ABC123');
    expect(onGameStart).toHaveBeenCalledWith('g1');
    await userEvent.click(within(row).getByRole('button', { name: 'Decline' }));
    expect(api.declineChallenge).toHaveBeenCalledWith('l1');
  });

  it('shows why a challenge could not be joined and refreshes', async () => {
    const api = makeApi({
      challenges: [{ lobbyId: 'l1', inviteCode: 'ABC123', from: u('gus'), initial_time_sec: null, increment_sec: null, expires_at: 'x' }],
      acceptChallenge: vi.fn(async () => ({ ok: false as const, error: 'This lobby has expired' })),
    });
    render(<FriendsPanel api={api} onGameStart={vi.fn()} />);
    expect(screen.getByText(/Untimed/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This lobby has expired');
    expect(api.refresh).toHaveBeenCalled();
  });

  it('shows empty, loading and error states', () => {
    const { rerender } = render(<FriendsPanel api={makeApi()} onGameStart={vi.fn()} />);
    expect(screen.getByText(/no friends yet/i)).toBeInTheDocument();
    rerender(<FriendsPanel api={makeApi({ loading: true })} onGameStart={vi.fn()} />);
    expect(screen.getByText(/loading friends/i)).toBeInTheDocument();
    rerender(<FriendsPanel api={makeApi({ error: 'Failed to load friends' })} onGameStart={vi.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Failed to load friends');
  });
});
