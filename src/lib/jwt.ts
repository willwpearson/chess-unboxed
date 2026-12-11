import jwt from 'jsonwebtoken';

// Centralized JWT secret handling. Fails fast at import time when JWT_SECRET
// is missing outside dev mode, instead of silently signing/verifying tokens
// with a hardcoded default that would let anyone forge a session.
const isDevMode = process.env.NEXT_PUBLIC_DEV_MODE === 'true';

function resolveSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (secret) return secret;
  if (isDevMode) return 'dev-mode-insecure-secret-do-not-use-in-production';
  throw new Error(
    'JWT_SECRET environment variable is not set. Refusing to start with an insecure default.'
  );
}

export const JWT_SECRET = resolveSecret();
export const JWT_EXPIRES_IN = '7d';
/** Same lifetime as the token, for the session row and the cookie. */
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface AuthTokenPayload {
  userId: string;
  /** The user_sessions row this token belongs to; checked on every request. */
  sessionId: string;
  username: string;
  email?: string;
  isGuest?: boolean;
}

export function signAuthToken(payload: AuthTokenPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}

export function verifyAuthToken(token: string): AuthTokenPayload {
  return jwt.verify(token, JWT_SECRET) as AuthTokenPayload;
}
