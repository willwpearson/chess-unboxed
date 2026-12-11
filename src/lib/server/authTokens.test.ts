import { describe, expect, it } from 'vitest';
import { createAuthToken, hashAuthToken, isAuthTokenRedeemable } from './authTokens';

describe('authTokens', () => {
  it('creates a 256-bit hex token whose stored hash is its SHA-256', () => {
    const { rawToken, tokenHash } = createAuthToken();
    expect(rawToken).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenHash).toBe(hashAuthToken(rawToken));
    expect(tokenHash).not.toBe(rawToken);
  });

  it('never repeats a token', () => {
    expect(createAuthToken().rawToken).not.toBe(createAuthToken().rawToken);
  });

  it('hashes deterministically', () => {
    expect(hashAuthToken('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('only redeems unused, unexpired tokens', () => {
    const now = new Date('2026-12-04T12:00:00Z');
    expect(isAuthTokenRedeemable({ used_at: null, expires_at: '2026-12-04T13:00:00Z' }, now)).toBe(true);
    expect(isAuthTokenRedeemable({ used_at: '2026-12-04T11:00:00Z', expires_at: '2026-12-04T13:00:00Z' }, now)).toBe(false);
    expect(isAuthTokenRedeemable({ used_at: null, expires_at: '2026-12-04T11:59:59Z' }, now)).toBe(false);
  });
});
