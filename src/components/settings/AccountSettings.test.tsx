import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccountSettings } from './AccountSettings';

const useAuthMock = vi.fn();
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => useAuthMock() }));

const user = { id: 'user-1', email: 'alice@example.com', username: 'alice', is_verified: true };

describe('AccountSettings email change', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  it('opens the dialog and shows the pending address once requested', async () => {
    useAuthMock.mockReturnValue({ user, isGuest: false });
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: { pendingEmail: 'new@example.com' } }), { status: 200 })
    );
    const onNotification = vi.fn();
    render(<AccountSettings isLoading={false} onNotification={onNotification} />);

    await userEvent.click(screen.getByRole('button', { name: /change email/i }));
    await userEvent.type(screen.getByLabelText('New Email'), 'new@example.com');
    await userEvent.type(screen.getByLabelText('Current Password'), 'hunter22');
    await userEvent.click(screen.getByRole('button', { name: 'Send Confirmation' }));

    expect(await screen.findByText(/open the link to finish/i)).toBeInTheDocument();
    expect(onNotification).toHaveBeenCalledWith({ type: 'success', message: 'Confirmation link sent to new@example.com.' });
  });

  it('hides email changes for guests', () => {
    useAuthMock.mockReturnValue({ user: { ...user, email: null }, isGuest: true });
    render(<AccountSettings isLoading={false} onNotification={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /change email/i })).not.toBeInTheDocument();
  });
});
