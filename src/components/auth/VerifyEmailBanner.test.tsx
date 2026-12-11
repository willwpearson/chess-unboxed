import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { VerifyEmailBanner } from './VerifyEmailBanner';

describe('VerifyEmailBanner', () => {
  it('names the address and explains why to verify', () => {
    render(<VerifyEmailBanner email="alice@example.com" onResend={vi.fn()} />);
    expect(screen.getByText('alice@example.com')).toBeInTheDocument();
    expect(screen.getByText(/to play ranked/i)).toBeInTheDocument();
  });

  it('resends and confirms it was sent', async () => {
    const onResend = vi.fn(async () => ({ success: true }));
    render(<VerifyEmailBanner email="alice@example.com" onResend={onResend} />);
    await userEvent.click(screen.getByRole('button', { name: 'Resend email' }));
    expect(onResend).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/check your inbox/i)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows the error and lets you try again', async () => {
    const onResend = vi.fn(async () => ({ success: false, error: 'Too many requests' }));
    render(<VerifyEmailBanner email="alice@example.com" onResend={onResend} />);
    await userEvent.click(screen.getByRole('button', { name: 'Resend email' }));
    expect(await screen.findByText('Too many requests')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resend email' })).toBeEnabled();
  });
});
