// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { setLogSink, type LogEntry } from '@/lib/logger';

vi.mock('@/lib/server/authUser', () => ({ readAuthToken: vi.fn(() => null) }));

const { POST } = await import('./route');
const { readAuthToken } = await import('@/lib/server/authUser');

let ipCounter = 0;
function request(body: unknown, { ip = `10.0.0.${++ipCounter}`, raw = false } = {}) {
  return new NextRequest('http://localhost/api/client-errors', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip, 'user-agent': 'vitest' },
    body: raw ? (body as string) : JSON.stringify(body),
  });
}

const valid = { message: 'Boom', source: 'boundary', path: '/game/1', digest: 'abc', stack: 'Error: Boom\n at x' };

describe('POST /api/client-errors', () => {
  let entries: LogEntry[];
  let restore: () => void;

  beforeEach(() => {
    entries = [];
    restore = setLogSink((e) => entries.push(e));
    vi.mocked(readAuthToken).mockReturnValue(null);
  });

  afterEach(() => restore());

  it('logs a valid report and returns 204', async () => {
    // Only tags the log, so a signature check is enough (no session lookup).
    vi.mocked(readAuthToken).mockReturnValue({ userId: 'user-1', sessionId: 's1', username: 'u' });
    const res = await POST(request(valid));
    expect(res.status).toBe(204);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      level: 'error',
      scope: 'client',
      msg: 'Client error',
      context: { message: 'Boom', source: 'boundary', path: '/game/1', digest: 'abc', userId: 'user-1', userAgent: 'vitest' },
    });
  });

  it('strips any query string from the path', async () => {
    await POST(request({ ...valid, path: '/reset-password?token=secret' }));
    expect(entries[0].context.path).toBe('/reset-password');
  });

  it.each([
    ['missing message', { source: 'window' }],
    ['unknown source', { ...valid, source: 'server' }],
    ['absolute URL as path', { ...valid, path: 'https://evil.example/x' }],
    ['overlong message', { ...valid, message: 'x'.repeat(1001) }],
  ])('rejects %s with 400 and logs nothing', async (_name, body) => {
    const res = await POST(request(body));
    expect(res.status).toBe(400);
    expect(entries).toHaveLength(0);
  });

  it('rejects malformed JSON and oversized bodies', async () => {
    expect((await POST(request('{not json', { raw: true }))).status).toBe(400);
    expect((await POST(request('x'.repeat(10_001), { raw: true }))).status).toBe(413);
    expect(entries).toHaveLength(0);
  });

  it('rate-limits per IP', async () => {
    const ip = '192.0.2.99';
    for (let i = 0; i < 30; i++) expect((await POST(request(valid, { ip }))).status).toBe(204);
    const res = await POST(request(valid, { ip }));
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBeTruthy();
    expect((await POST(request(valid))).status).toBe(204); // other IPs unaffected
  });
});
