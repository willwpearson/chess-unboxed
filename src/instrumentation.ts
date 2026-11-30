import type { Instrumentation } from 'next';
import { createLogger } from '@/lib/logger';

const log = createLogger('server');

/**
 * Logs every unhandled server error (route handlers, server components,
 * server actions, proxy) as one structured line. Headers are deliberately
 * not logged (cookies hold the session JWT), and the query string is
 * dropped from the path (reset links carry tokens).
 */
export const onRequestError: Instrumentation.onRequestError = (err, request, context) => {
  log.error('Unhandled request error', {
    err,
    method: request.method,
    path: request.path.split('?')[0],
    routePath: context.routePath,
    routeType: context.routeType,
  });
};
