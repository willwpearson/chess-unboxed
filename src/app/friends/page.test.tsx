import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import FriendsPage from './page';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/components/layout/Header', () => ({ Header: () => null }));
vi.mock('@/components/layout/Footer', () => ({ Footer: () => null }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: vi.fn() }));
vi.mock('@/hooks/useFriends', () => ({ useFriends: vi.fn(() => ({ marker: 'api' })) }));
vi.mock('@/components/friends/FriendsPanel', () => ({
  FriendsPanel: ({ onGameStart }: { onGameStart: (id: string) => void }) => (
    <button onClick={() => onGameStart('g1')}>panel</button>
  ),
}));

const { useAuth } = await import('@/hooks/useAuth');
const { useFriends } = await import('@/hooks/useFriends');

describe('FriendsPage', () => {
  beforeEach(() => push.mockClear());

  it('shows the panel to signed-in users and opens accepted challenges', () => {
    vi.mocked(useAuth).mockReturnValue({ isAuthenticated: true, isLoading: false, isGuest: false } as any);
    render(<FriendsPage />);
    expect(useFriends).toHaveBeenLastCalledWith({ enabled: true });
    screen.getByRole('button', { name: 'panel' }).click();
    expect(push).toHaveBeenCalledWith('/game/g1');
  });

  it('asks guests to create an account, without polling', () => {
    vi.mocked(useAuth).mockReturnValue({ isAuthenticated: true, isLoading: false, isGuest: true } as any);
    render(<FriendsPage />);
    expect(screen.getByText(/create an account/i)).toBeInTheDocument();
    expect(useFriends).toHaveBeenLastCalledWith({ enabled: false });
  });

  it('sends signed-out visitors to log in', () => {
    vi.mocked(useAuth).mockReturnValue({ isAuthenticated: false, isLoading: false, isGuest: false } as any);
    render(<FriendsPage />);
    expect(push).toHaveBeenCalledWith('/login');
  });
});
