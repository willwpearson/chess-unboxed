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

describe('AccountSettings delete account', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  async function openDialog() {
    render(<AccountSettings isLoading={false} onNotification={onNotification} />);
    await userEvent.click(screen.getByRole('button', { name: /delete account/i }));
  }
  const onNotification = vi.fn();
  const confirmButton = () => screen.getAllByRole('button', { name: /delete account/i }).at(-1)!;

  it('needs the password and DELETE, then sends both', async () => {
    useAuthMock.mockReturnValue({ user, isGuest: false });
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }));
    // Navigating away after success isn't possible in jsdom; stub the setter.
    const location = { href: '' };
    vi.stubGlobal('location', location);
    Object.defineProperty(window, 'location', { value: location, configurable: true });

    await openDialog();
    expect(confirmButton()).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Type DELETE to confirm'), 'DELETE');
    expect(confirmButton()).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Your password'), 'hunter22');
    expect(confirmButton()).toBeEnabled();

    await userEvent.click(confirmButton());
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe('/api/users/delete-account');
    expect(init).toMatchObject({ method: 'DELETE' });
    expect(JSON.parse(String(init!.body))).toEqual({ password: 'hunter22', confirmText: 'DELETE' });
  });

  it("shows the server's error, e.g. a wrong password", async () => {
    useAuthMock.mockReturnValue({ user, isGuest: false });
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ success: false, error: 'Incorrect password' }), { status: 400 }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    onNotification.mockClear();

    await openDialog();
    await userEvent.type(screen.getByLabelText('Your password'), 'wrong');
    await userEvent.type(screen.getByLabelText('Type DELETE to confirm'), 'DELETE');
    await userEvent.click(confirmButton());
    expect(onNotification).toHaveBeenCalledWith({ type: 'error', message: 'Incorrect password' });
  });

  it('is not offered to guests, who have no password', () => {
    useAuthMock.mockReturnValue({ user: { ...user, email: null }, isGuest: true });
    render(<AccountSettings isLoading={false} onNotification={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /delete account/i })).not.toBeInTheDocument();
  });
});
