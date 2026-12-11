import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Header } from './Header';

const useAuthMock = vi.fn();
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => useAuthMock() }));
vi.mock('@/components/providers/ThemeProvider', () => ({
  useTheme: () => ({ resolvedTheme: 'dark', toggleTheme: vi.fn() }),
}));

function authedUser(overrides: Record<string, any> = {}) {
  return {
    id: 'user-1',
    username: 'tester',
    display_name: 'Tester',
    current_rating: 1200,
    ...overrides,
  };
}

describe('Header', () => {
  it('links to /puzzles when authenticated', () => {
    useAuthMock.mockReturnValue({ user: authedUser(), isAuthenticated: true, logout: vi.fn() });
    render(<Header />);

    const link = screen.getByRole('link', { name: /puzzles/i });
    expect(link).toHaveAttribute('href', '/puzzles');
    expect(screen.getByRole('link', { name: /friends/i })).toHaveAttribute('href', '/friends');
  });

  it('omits the nav links when logged out', () => {
    useAuthMock.mockReturnValue({ user: null, isAuthenticated: false, logout: vi.fn() });
    render(<Header />);

    expect(screen.queryByRole('link', { name: /puzzles/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /friends/i })).not.toBeInTheDocument();
  });

  it('prompts an unverified account to verify its email', () => {
    useAuthMock.mockReturnValue({
      user: authedUser({ email: 'tester@example.com', is_verified: false }),
      isAuthenticated: true,
      isGuest: false,
      logout: vi.fn(),
      resendVerification: vi.fn(),
    });
    render(<Header />);
    expect(screen.getByRole('button', { name: 'Resend email' })).toBeInTheDocument();
  });

  it('does not prompt verified accounts or guests', () => {
    useAuthMock.mockReturnValue({
      user: authedUser({ email: 'tester@example.com', is_verified: true }),
      isAuthenticated: true,
      isGuest: false,
      logout: vi.fn(),
    });
    const { unmount } = render(<Header />);
    expect(screen.queryByRole('button', { name: 'Resend email' })).not.toBeInTheDocument();
    unmount();

    useAuthMock.mockReturnValue({
      user: authedUser({ email: null, is_verified: false }),
      isAuthenticated: true,
      isGuest: true,
      logout: vi.fn(),
    });
    render(<Header />);
    expect(screen.queryByRole('button', { name: 'Resend email' })).not.toBeInTheDocument();
  });
});
