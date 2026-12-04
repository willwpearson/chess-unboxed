import { z } from 'zod';

// Single source of truth for password rules, shared by register,
// reset-password, change-password and the matching client-side forms.
// Client-safe: no server-only imports.

export const PASSWORD_MIN_LENGTH = 6;

// bcrypt only hashes the first 72 bytes; anything past that is silently
// ignored, so a longer password would give a false sense of strength.
export const PASSWORD_MAX_BYTES = 72;

export const PASSWORD_HASH_ROUNDS = 12;

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
  .refine(
    (value) => new TextEncoder().encode(value).length <= PASSWORD_MAX_BYTES,
    `Password must be at most ${PASSWORD_MAX_BYTES} bytes`
  );

/** Client-side check mirroring `passwordSchema`; returns an error message or null. */
export function passwordError(value: string): string | null {
  const result = passwordSchema.safeParse(value);
  return result.success ? null : result.error.errors[0].message;
}
