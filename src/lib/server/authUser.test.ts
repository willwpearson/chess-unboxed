import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import jwt from 'jsonwebtoken';
import { JWT_SECRET, signAuthToken } from '@/lib/jwt';

const isSessionActive = vi.fn();
vi.mock('@/lib/server/sessions', () => ({ isSessionActive: (...args: unknown[]) => isSessionActive(...args) }));

const { getAuthSession, getAuthUserId, readAuthToken } = await import('./authUser');

function requestWith({ cookie, bearer }: { cookie?: string; bearer?: string }): NextRequest {
  const headers = new Headers();
  if (cookie) headers.set('cookie', `auth-token=${cookie}`);
  if (bearer) headers.set('authorization', `Bearer ${bearer}`);
  return new NextRequest('http://localhost/api/anything', { headers });
}
const token = (userId: string, sessionId = `${userId}-session`) => signAuthToken({ userId, sessionId, username: userId });

beforeEach(() => {
  isSessionActive.mockReset();
  isSessionActive.mockResolvedValue(true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('getAuthUserId', () => {
  it('returns null when no token is present, or it is invalid', async () => {
    expect(await getAuthUserId(requestWith({}))).toBeNull();
    expect(await getAuthUserId(requestWith({ cookie: 'garbage' }))).toBeNull();
    expect(isSessionActive).not.toHaveBeenCalled();
  });

  it('returns the user while the session the token names is active', async () => {
    expect(await getAuthUserId(requestWith({ cookie: token('user-1', 'sess-1') }))).toBe('user-1');
    expect(isSessionActive).toHaveBeenCalledWith('sess-1', 'user-1');
  });

  it('returns null once that session is revoked or expired', async () => {
    isSessionActive.mockResolvedValue(false);
    expect(await getAuthUserId(requestWith({ cookie: token('user-1') }))).toBeNull();
  });

  it('refuses a correctly signed token that names no session (issued before this change)', async () => {
    const legacy = jwt.sign({ userId: 'user-1', username: 'alice' }, JWT_SECRET, { expiresIn: '7d' });
    expect(await getAuthUserId(requestWith({ cookie: legacy }))).toBeNull();
    expect(isSessionActive).not.toHaveBeenCalled();
  });

  it('fails closed when the session lookup errors', async () => {
    isSessionActive.mockRejectedValue(new Error('db down'));
    expect(await getAuthUserId(requestWith({ cookie: token('user-1') }))).toBeNull();
  });

  it('reads a bearer token when no cookie is set, preferring the cookie when both are', async () => {
    expect(await getAuthUserId(requestWith({ bearer: token('user-2') }))).toBe('user-2');
    expect(await getAuthUserId(requestWith({ cookie: token('cookie-user'), bearer: token('bearer-user') }))).toBe('cookie-user');
  });
});

describe('getAuthSession', () => {
  it('returns the user and session ids', async () => {
    expect(await getAuthSession(requestWith({ cookie: token('user-1', 'sess-1') }))).toEqual({ userId: 'user-1', sessionId: 'sess-1' });
  });
});

describe('readAuthToken', () => {
  it('checks only the signature, never the session', () => {
    expect(readAuthToken(requestWith({ cookie: token('user-1', 'sess-1') }))).toMatchObject({ userId: 'user-1', sessionId: 'sess-1' });
    expect(readAuthToken(requestWith({ cookie: 'garbage' }))).toBeNull();
    expect(isSessionActive).not.toHaveBeenCalled();
  });
});
