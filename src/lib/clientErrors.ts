/**
 * Browser error capture. Errors are logged to the console and POSTed to
 * /api/client-errors, which writes them to the server log — the one place
 * both client and server errors end up without an external service.
 */

import { createLogger, serializeError } from './logger';

export const CLIENT_ERROR_ENDPOINT = '/api/client-errors';
/** Per page load, so a render loop can't flood the endpoint. */
export const MAX_REPORTS_PER_PAGE = 10;

export type ClientErrorSource = 'window' | 'unhandledrejection' | 'boundary' | 'global-boundary';

export interface ClientErrorReport {
  message: string;
  source: ClientErrorSource;
  stack?: string;
  digest?: string;
  /** Pathname only — query strings can hold tokens (e.g. password reset links). */
  path?: string;
}

const log = createLogger('client');
let sent = 0;
const seen = new Set<string>();

/** Test hook: forget what's been reported on this "page". */
export function resetClientErrorState(): void {
  sent = 0;
  seen.clear();
}

export function reportClientError(error: unknown, source: ClientErrorSource): void {
  if (typeof window === 'undefined') return;
  const details = serializeError(error);
  const report: ClientErrorReport = {
    message: String(details.message ?? 'Unknown error').slice(0, 1000),
    source,
    stack: typeof details.stack === 'string' ? details.stack.slice(0, 5000) : undefined,
    digest: typeof details.digest === 'string' ? details.digest.slice(0, 100) : undefined,
    path: window.location.pathname.slice(0, 500),
  };

  log.error(report.message, { err: error, source });

  const key = `${source}:${report.message}`;
  if (seen.has(key) || sent >= MAX_REPORTS_PER_PAGE) return;
  seen.add(key);
  sent++;

  try {
    void fetch(CLIENT_ERROR_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(report),
      keepalive: true,
    }).catch(() => {
      // Reporting is best-effort; never throw from the error path.
    });
  } catch {
    // fetch unavailable
  }
}

/** Installs window-level handlers once. Returns an uninstall function. */
export function installClientErrorHandlers(): () => void {
  if (typeof window === 'undefined') return () => {};
  const onError = (event: ErrorEvent) => reportClientError(event.error ?? event.message, 'window');
  const onRejection = (event: PromiseRejectionEvent) => reportClientError(event.reason, 'unhandledrejection');
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}
