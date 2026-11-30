import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAppEnv, resolveAppEnv } from './appEnv';

describe('resolveAppEnv', () => {
  it.each([
    [{ VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'main' }, 'production'],
    [{ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'staging' }, 'staging'],
    [{ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'feat/something' }, 'preview'],
    [{ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'staging-old' }, 'preview'],
    [{ VERCEL_ENV: 'development' }, 'development'],
    [{}, 'development'],
  ])('%j → %s', (env, expected) => {
    expect(resolveAppEnv(env)).toBe(expected);
  });

  it('lets an explicit NEXT_PUBLIC_APP_ENV win, but ignores invalid values', () => {
    expect(resolveAppEnv({ NEXT_PUBLIC_APP_ENV: 'staging', VERCEL_ENV: 'production' })).toBe('staging');
    expect(resolveAppEnv({ NEXT_PUBLIC_APP_ENV: 'prod', VERCEL_ENV: 'production' })).toBe('production');
  });
});

describe('getAppEnv', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('reads the inlined NEXT_PUBLIC_APP_ENV', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_ENV', 'preview');
    expect(getAppEnv()).toBe('preview');
  });

  it('falls back to the Vercel variables when it is not set', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_ENV', '');
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('VERCEL_GIT_COMMIT_REF', 'staging');
    expect(getAppEnv()).toBe('staging');
  });
});
