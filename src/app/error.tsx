'use client';

import { ErrorFallback } from '@/components/ui/ErrorFallback';

export default function Error({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return <ErrorFallback error={error} retry={retry} />;
}
