// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { consoleSink, createLogger, minLevel, sanitize, serializeError, setLogSink, type LogEntry } from './logger';

function capture() {
  const entries: LogEntry[] = [];
  const restore = setLogSink((e) => entries.push(e));
  return { entries, restore };
}

describe('createLogger', () => {
  let restore = () => {};
  afterEach(() => {
    restore();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('writes scoped entries with merged child context', () => {
    const cap = capture();
    restore = cap.restore;
    const log = createLogger('api/test', { requestId: 'r1' }).child({ gameId: 'g1' });
    log.warn('Something odd', { attempt: 2 });
    expect(cap.entries).toHaveLength(1);
    expect(cap.entries[0]).toMatchObject({
      level: 'warn',
      scope: 'api/test',
      msg: 'Something odd',
      context: { requestId: 'r1', gameId: 'g1', attempt: 2 },
    });
    expect(new Date(cap.entries[0].ts).toString()).not.toBe('Invalid Date');
  });

  it('drops entries below LOG_LEVEL', () => {
    vi.stubEnv('LOG_LEVEL', 'warn');
    const cap = capture();
    restore = cap.restore;
    const log = createLogger('x');
    log.debug('d');
    log.info('i');
    log.warn('w');
    log.error('e');
    expect(cap.entries.map((e) => e.level)).toEqual(['warn', 'error']);
  });

  it('defaults to info in production and debug elsewhere, ignoring junk LOG_LEVEL', () => {
    vi.stubEnv('LOG_LEVEL', 'loud');
    vi.stubEnv('NODE_ENV', 'production');
    expect(minLevel()).toBe('info');
    vi.stubEnv('NODE_ENV', 'development');
    expect(minLevel()).toBe('debug');
  });

  it('never throws, even if the sink does', () => {
    restore = setLogSink(() => {
      throw new Error('sink down');
    });
    expect(() => createLogger('x').error('boom')).not.toThrow();
  });

  it('tags server lines with the app environment', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_ENV', 'staging');
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    consoleSink({ ts: 't', level: 'info', scope: 's', msg: 'm', context: {} });
    expect(JSON.parse(info.mock.calls[0][0] as string).env).toBe('staging');
  });

  it('writes one JSON line per entry on the server, using the matching console method', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    consoleSink({ ts: 't', level: 'error', scope: 's', msg: 'm', context: { gameId: 'g1' } });
    const line = error.mock.calls[0][0] as string;
    expect(JSON.parse(line)).toEqual({ ts: 't', level: 'error', env: 'development', scope: 's', msg: 'm', gameId: 'g1' });
    expect(line).not.toContain('\n');
  });
});

describe('sanitize', () => {
  it('redacts secret-looking keys at any depth', () => {
    const out = sanitize({
      password: 'hunter2',
      user: { password_hash: 'x', email: 'a@b.c', session: { token: 't', refreshToken: 'r' } },
      headers: { authorization: 'Bearer abc', cookie: 'auth-token=abc' },
      JWT_SECRET: 's',
      apiKey: 'k',
      resetUrl: 'https://app/reset?token=abc',
    });
    expect(out).toEqual({
      password: '[redacted]',
      user: { password_hash: '[redacted]', email: 'a@b.c', session: { token: '[redacted]', refreshToken: '[redacted]' } },
      headers: { authorization: '[redacted]', cookie: '[redacted]' },
      JWT_SECRET: '[redacted]',
      apiKey: '[redacted]',
      resetUrl: '[redacted]',
    });
  });

  it('caps long strings, long arrays and deep nesting, and survives cycles', () => {
    const cyclic: Record<string, unknown> = { name: 'a' };
    cyclic.self = cyclic;
    const deep = { a: { b: { c: { d: { e: { f: 1 } } } } } };
    const out = sanitize({ s: 'x'.repeat(3000), arr: Array.from({ length: 150 }, (_, i) => i), cyclic, deep });
    expect(out).toEqual({
      s: `${'x'.repeat(2000)}…[+1000 chars]`,
      arr: [...Array.from({ length: 100 }, (_, i) => i), '…[+50 items]'],
      cyclic: { name: 'a', self: '[circular]' },
      deep: { a: { b: { c: { d: '[truncated]' } } } },
    });
  });

  it('converts dates, bigints and errors, and drops functions', () => {
    const out = sanitize({ when: new Date(0), n: BigInt(5), fn: () => 1, err: new Error('bad') });
    expect(out).toMatchObject({ when: '1970-01-01T00:00:00.000Z', n: '5', err: { name: 'Error', message: 'bad' } });
    expect(Object.keys(out as object)).not.toContain('fn');
  });
});

describe('serializeError', () => {
  it('keeps name, message, stack, code, digest and cause', () => {
    const err = Object.assign(new Error('outer'), { cause: new Error('inner'), code: 'E1', digest: 'abc' });
    const out = serializeError(err);
    expect(out).toMatchObject({ name: 'Error', message: 'outer', code: 'E1', digest: 'abc', cause: { message: 'inner' } });
    expect(typeof out.stack).toBe('string');
  });

  it('handles plain-object errors (e.g. Supabase) and primitives', () => {
    expect(serializeError({ message: 'duplicate key', code: '23505' })).toEqual({ message: 'duplicate key', code: '23505' });
    expect(serializeError('nope')).toEqual({ message: 'nope' });
  });
});
