import { describe, expect, it } from 'vitest';
import { passwordError, passwordSchema, PASSWORD_MAX_BYTES, PASSWORD_MIN_LENGTH } from './passwordPolicy';

describe('passwordSchema', () => {
  it('accepts a password at the minimum length', () => {
    expect(passwordSchema.safeParse('a'.repeat(PASSWORD_MIN_LENGTH)).success).toBe(true);
  });

  it('rejects a password below the minimum length', () => {
    expect(passwordSchema.safeParse('a'.repeat(PASSWORD_MIN_LENGTH - 1)).success).toBe(false);
  });

  it('accepts exactly the bcrypt byte limit', () => {
    expect(passwordSchema.safeParse('a'.repeat(PASSWORD_MAX_BYTES)).success).toBe(true);
  });

  it('rejects a password past the bcrypt byte limit', () => {
    expect(passwordSchema.safeParse('a'.repeat(PASSWORD_MAX_BYTES + 1)).success).toBe(false);
  });

  it('measures the limit in bytes, not characters', () => {
    // 'é' is 2 bytes in UTF-8: 37 of them is 74 bytes but only 37 characters.
    expect(passwordSchema.safeParse('é'.repeat(37)).success).toBe(false);
    expect(passwordSchema.safeParse('é'.repeat(36)).success).toBe(true);
  });

  it('rejects non-strings', () => {
    expect(passwordSchema.safeParse(12345678).success).toBe(false);
    expect(passwordSchema.safeParse(undefined).success).toBe(false);
  });
});

describe('passwordError', () => {
  it('returns null for a valid password', () => {
    expect(passwordError('hunter22')).toBeNull();
  });

  it('returns the minimum-length message for a short password', () => {
    expect(passwordError('abc')).toBe(`Password must be at least ${PASSWORD_MIN_LENGTH} characters`);
  });

  it('returns the byte-limit message for an over-long password', () => {
    expect(passwordError('a'.repeat(PASSWORD_MAX_BYTES + 1))).toMatch(/at most/);
  });
});
