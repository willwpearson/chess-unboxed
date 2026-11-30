'use client';

import './globals.css';
import { ErrorFallback } from '@/components/ui/ErrorFallback';

// Replaces the root layout when it fails, so it renders its own document.
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased bg-surface-base text-fg">
        <title>Something went wrong · Chess Unboxed</title>
        <ErrorFallback error={error} retry={retry} source="global-boundary" />
      </body>
    </html>
  );
}
