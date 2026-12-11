import React, { StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { VerifyEmailStatus } from './VerifyEmailStatus';

describe('VerifyEmailStatus', () => {
  it('verifies the token exactly once, even under StrictMode', async () => {
    const verify = vi.fn(async () => ({ success: true }));
    render(
      <StrictMode>
        <VerifyEmailStatus token="tok" verify={verify} />
      </StrictMode>
    );
    expect(screen.getByText(/verifying your email/i)).toBeInTheDocument();
    expect(await screen.findByText('Email verified')).toBeInTheDocument();
    expect(verify).toHaveBeenCalledTimes(1);
    expect(verify).toHaveBeenCalledWith('tok');
    expect(screen.getByRole('link', { name: /ranked match/i })).toHaveAttribute('href', '/play/unboxed/quick-match');
  });

  it('explains a bad link and how to get a new one', async () => {
    const verify = vi.fn(async () => ({ success: false, error: 'This verification link is invalid or has expired.' }));
    render(<VerifyEmailStatus token="bad" verify={verify} />);
    expect(await screen.findByText('Link not valid')).toBeInTheDocument();
    expect(screen.getByText(/invalid or has expired/i)).toBeInTheDocument();
    expect(screen.getByText(/resend email/i)).toBeInTheDocument();
  });

  it('confirms an email change and links back to settings', async () => {
    const verify = vi.fn(async () => ({ success: true, purpose: 'change_email' as const }));
    render(<VerifyEmailStatus token="tok" verify={verify} />);
    expect(await screen.findByText('Email changed')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /back to settings/i })).toHaveAttribute('href', '/settings');
  });
});
