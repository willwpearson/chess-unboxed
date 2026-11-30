'use client';

import React, { useEffect } from 'react';
import { reportClientError, type ClientErrorSource } from '@/lib/clientErrors';
import { Button } from './Button';

interface ErrorFallbackProps {
  error: Error & { digest?: string };
  /** Re-fetch and re-render the failed segment. */
  retry: () => void;
  source?: Extract<ClientErrorSource, 'boundary' | 'global-boundary'>;
}

/**
 * Error boundary UI: reports the error once, then offers a retry. Shows the
 * error digest (server errors) so a user report can be matched to the
 * server log entry.
 */
export function ErrorFallback({ error, retry, source = 'boundary' }: ErrorFallbackProps) {
  useEffect(() => {
    reportClientError(error, source);
  }, [error, source]);

  return (
    <div role="alert" className="flex flex-col items-center justify-center gap-4 px-4 py-16 text-center">
      <h2 className="text-lg font-semibold text-fg">Something went wrong</h2>
      <p className="max-w-md text-sm text-fg-muted">
        The error has been logged. Try again, or reload the page if it keeps happening.
      </p>
      {error.digest && (
        <p className="text-xs text-fg-muted">
          Reference: <code className="font-mono">{error.digest}</code>
        </p>
      )}
      <Button onClick={() => retry()}>Try again</Button>
    </div>
  );
}
