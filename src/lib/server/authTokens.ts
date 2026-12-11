import crypto from 'crypto';

// Single-use tokens emailed to users (password reset, email verification).
// Only the SHA-256 of the token is stored, so a database leak can't be
// replayed as a working link.

/** SHA-256 hex digest of a raw emailed token, as stored in the *_tokens tables. */
export function hashAuthToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

/** A fresh random 256-bit token (hex) and the hash to store for it. */
export function createAuthToken(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(32).toString('hex');
  return { rawToken, tokenHash: hashAuthToken(rawToken) };
}

/** Whether a stored token row can still be redeemed. */
export function isAuthTokenRedeemable(row: { used_at?: string | null; expires_at: string }, now = new Date()): boolean {
  return !row.used_at && new Date(row.expires_at) > now;
}

/** Base URL for links in emails. */
export function appUrl(): string {
  return process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
}
