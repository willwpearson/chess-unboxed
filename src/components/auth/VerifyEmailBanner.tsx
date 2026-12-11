'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui/Button';

export interface VerifyEmailBannerProps {
  email: string;
  onResend: () => Promise<{ success: boolean; error?: string }>;
}

// Prompt shown to signed-in accounts that haven't verified their email yet.
export function VerifyEmailBanner({ email, onResend }: VerifyEmailBannerProps) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);

  const handleResend = async () => {
    setState('sending');
    const result = await onResend();
    if (result.success) {
      setState('sent');
    } else {
      setState('error');
      setError(result.error ?? 'Could not send the email.');
    }
  };

  return (
    <div className="bg-accent-primary/10 border-b border-accent-primary/20" role="status">
      <div className="container mx-auto px-4 py-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm">
        <span className="text-fg">
          Verify your email (<span className="font-medium">{email}</span>) to play ranked games.
        </span>
        {state === 'sent' ? (
          <span className="text-fg-secondary">Sent. Check your inbox.</span>
        ) : (
          <Button size="sm" variant="outline" onClick={handleResend} disabled={state === 'sending'}>
            {state === 'sending' ? 'Sending…' : 'Resend email'}
          </Button>
        )}
        {state === 'error' && <span className="text-status-danger">{error}</span>}
      </div>
    </div>
  );
}
