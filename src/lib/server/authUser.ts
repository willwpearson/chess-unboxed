import { NextRequest } from 'next/server';
import { verifyAuthToken, type AuthTokenPayload } from '@/lib/jwt';
import { isSessionActive } from '@/lib/server/sessions';
import { createLogger } from '@/lib/logger';

const log = createLogger('lib/server/authUser');

export interface AuthSession {
  userId: string;
  sessionId: string;
}

/**
 * The request's token if its signature and expiry are valid. Does NOT check
 * the session is still active, so it must not be used to authorize anything:
 * it's for logout (revoking the session the token names) and for tagging
 * logs.
 */
export function readAuthToken(request: NextRequest): AuthTokenPayload | null {
  const cookieToken = request.cookies.get('auth-token')?.value;
  const authHeader = request.headers.get('authorization');
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
  const token = cookieToken || bearerToken;
  if (!token) return null;
  try {
    return verifyAuthToken(token);
  } catch {
    return null;
  }
}

/**
 * The signed-in user and session, or null. A token only counts while the
 * session it names is active: logged out, revoked by a password change or
 * reset, or expired all mean null. Tokens from before sessions were carried
 * in the JWT have no session id and are refused (the user signs in again).
 * A failed lookup also means null: fail closed.
 */
export async function getAuthSession(request: NextRequest): Promise<AuthSession | null> {
  const payload = readAuthToken(request);
  if (!payload?.userId || typeof payload.sessionId !== 'string' || !payload.sessionId) return null;
  try {
    if (!(await isSessionActive(payload.sessionId, payload.userId))) return null;
  } catch (err) {
    log.error('Session lookup failed', { err, userId: payload.userId });
    return null;
  }
  return { userId: payload.userId, sessionId: payload.sessionId };
}

export async function getAuthUserId(request: NextRequest): Promise<string | null> {
  return (await getAuthSession(request))?.userId ?? null;
}
