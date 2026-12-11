'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Card } from '@/components/ui/Card';

export interface VerifyEmailStatusProps {
  token: string;
  verify: (token: string) => Promise<{ success: boolean; error?: string; purpose?: 'verify' | 'change_email' }>;
}

// Redeems a verification link. The token is single use, so the request must
// go out exactly once even when React runs effects twice in development.
export function VerifyEmailStatus({ token, verify }: VerifyEmailStatusProps) {
  const [state, setState] = useState<'verifying' | 'verified' | 'failed'>('verifying');
  const [error, setError] = useState<string | null>(null);
  const [emailChanged, setEmailChanged] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    verify(token).then((result) => {
      if (result.success) {
        setEmailChanged(result.purpose === 'change_email');
        setState('verified');
      } else {
        setState('failed');
        setError(result.error ?? 'This verification link is invalid or has expired.');
      }
    });
  }, [token, verify]);

  return (
    <Card className="w-full max-w-md mx-auto p-6">
      <div className="text-center" role="status">
        {state === 'verifying' && <p className="text-fg-secondary">Verifying your email…</p>}
        {state === 'verified' && emailChanged && (
          <>
            <h2 className="text-2xl font-bold text-fg mb-2">Email changed</h2>
            <p className="text-sm text-fg-secondary">Your account now uses this email address.</p>
            <Link href="/settings" className="inline-block mt-6 text-accent-primary hover:text-fg font-medium">
              Back to settings
            </Link>
          </>
        )}
        {state === 'verified' && !emailChanged && (
          <>
            <h2 className="text-2xl font-bold text-fg mb-2">Email verified</h2>
            <p className="text-sm text-fg-secondary">You can now play ranked games.</p>
            <Link
              href="/play/unboxed/quick-match"
              className="inline-block mt-6 text-accent-primary hover:text-fg font-medium"
            >
              Find a ranked match
            </Link>
          </>
        )}
        {state === 'failed' && (
          <>
            <h2 className="text-2xl font-bold text-fg mb-2">Link not valid</h2>
            <p className="text-sm text-fg-secondary">{error}</p>
            <p className="text-sm text-fg-secondary mt-2">
              Sign in and use &ldquo;Resend email&rdquo; at the top of the page to get a new link.
            </p>
          </>
        )}
      </div>
    </Card>
  );
}
