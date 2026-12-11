import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ChangeEmailDialog } from './ChangeEmailDialog';

function setup(currentEmail: string | null = 'alice@example.com') {
  const props = { isOpen: true, currentEmail, onClose: vi.fn(), onRequested: vi.fn() };
  render(<ChangeEmailDialog {...props} />);
  return props;
}

async function fill(email: string, password: string) {
  if (email) await userEvent.type(screen.getByLabelText('New Email'), email);
  if (password) await userEvent.type(screen.getByLabelText('Current Password'), password);
  await userEvent.click(screen.getByRole('button', { name: 'Send Confirmation' }));
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('ChangeEmailDialog', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  it('posts the new email and password, then reports the pending address and closes', async () => {
    vi.mocked(fetch).mockResolvedValue(json({ success: true, data: { pendingEmail: 'new@example.com' } }));
    const { onRequested, onClose } = setup();

    await fill(' new@example.com ', 'hunter22');

    expect(fetch).toHaveBeenCalledWith(
      '/api/users/change-email',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ newEmail: 'new@example.com', currentPassword: 'hunter22' }),
      })
    );
    expect(onRequested).toHaveBeenCalledWith('new@example.com');
    expect(onClose).toHaveBeenCalled();
  });

  it('checks the input before calling the server', async () => {
    setup();
    await fill('not-an-email', 'hunter22');
    expect(screen.getByRole('alert')).toHaveTextContent(/valid email/i);

    await userEvent.clear(screen.getByLabelText('New Email'));
    await userEvent.clear(screen.getByLabelText('Current Password'));
    await fill('ALICE@example.com', '');
    expect(screen.getByRole('alert')).toHaveTextContent(/already your email/i);

    await userEvent.clear(screen.getByLabelText('New Email'));
    await fill('new@example.com', '');
    expect(screen.getByRole('alert')).toHaveTextContent(/password is required/i);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('shows the server error and stays open', async () => {
    vi.mocked(fetch).mockResolvedValue(json({ success: false, error: 'Current password is incorrect' }, 400));
    const { onRequested, onClose } = setup();
    await fill('new@example.com', 'wrong');
    expect(await screen.findByRole('alert')).toHaveTextContent('Current password is incorrect');
    expect(onRequested).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('clears its fields when cancelled', async () => {
    const { onClose } = setup();
    await userEvent.type(screen.getByLabelText('New Email'), 'new@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
    expect(screen.getByLabelText('New Email')).toHaveValue('');
  });
});
