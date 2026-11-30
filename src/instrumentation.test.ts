// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { onRequestError } from './instrumentation';
import { setLogSink, type LogEntry } from '@/lib/logger';

describe('onRequestError', () => {
  let restore = () => {};
  afterEach(() => restore());

  it('logs the error with route info, without headers or query string', async () => {
    const entries: LogEntry[] = [];
    restore = setLogSink((e) => entries.push(e));

    await onRequestError(
      Object.assign(new Error('kaboom'), { digest: 'd42' }),
      {
        path: '/api/auth/reset-password?token=secret',
        method: 'POST',
        headers: { cookie: 'auth-token=jwt', authorization: 'Bearer x' },
      },
      {
        routerKind: 'App Router',
        routePath: '/api/auth/reset-password',
        routeType: 'route',
        renderSource: 'react-server-components',
        revalidateReason: undefined,
      },
    );

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      level: 'error',
      scope: 'server',
      msg: 'Unhandled request error',
      context: {
        method: 'POST',
        path: '/api/auth/reset-password',
        routePath: '/api/auth/reset-password',
        routeType: 'route',
        err: { message: 'kaboom', digest: 'd42' },
      },
    });
    const text = JSON.stringify(entries[0]);
    expect(text).not.toContain('secret');
    expect(text).not.toContain('jwt');
    expect(text).not.toContain('Bearer');
  });
});
