import type { NextRequest } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { SESSION_TTL_MS } from '@/lib/jwt';

/**
 * Sessions back every auth token: a JWT names its `user_sessions` row, and a
 * request is only authenticated while that row is active and unexpired. That
 * is what lets logout, password changes and resets actually sign people out.
 */

/**
 * How long a positive session check is trusted in this server instance. It
 * spares a query on every heartbeat or chat poll; the cost is that a session
 * revoked through another instance can keep working for up to this long.
 * Revoking through this instance takes effect at once.
 */
export const SESSION_CHECK_CACHE_MS = 5_000;

const recentlyActive = new Map<string, { userId: string; checkedAt: number }>();

function forget(predicate: (sessionId: string, userId: string) => boolean): void {
  for (const [sessionId, entry] of recentlyActive) {
    if (predicate(sessionId, entry.userId)) recentlyActive.delete(sessionId);
  }
}

/** Test hook: drop the in-process cache. */
export function clearSessionCache(): void {
  recentlyActive.clear();
}

/** Records a new session for a sign-in and returns its id. Throws if it can't be saved. */
export async function createSession(userId: string, request: NextRequest): Promise<string> {
  const userAgent = request.headers.get('user-agent')?.slice(0, 500) || '';
  const forwardedFor = request.headers.get('x-forwarded-for');
  const ipAddress = forwardedFor?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || null;

  const { data, error } = await supabaseAdmin
    .from('user_sessions')
    .insert({
      user_id: userId,
      device_info: { userAgent },
      ip_address: ipAddress,
      user_agent: userAgent,
      expires_at: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
      is_active: true,
    })
    .select('id')
    .single();
  if (error || !data?.id) throw error ?? new Error('Session insert returned no id');
  return data.id as string;
}

/** True while the session exists, belongs to the user, is active and hasn't expired. */
export async function isSessionActive(sessionId: string, userId: string): Promise<boolean> {
  const cached = recentlyActive.get(sessionId);
  if (cached && cached.userId === userId && Date.now() - cached.checkedAt < SESSION_CHECK_CACHE_MS) {
    return true;
  }

  const { data: rows, error } = await supabaseAdmin
    .from('user_sessions')
    .select('id, user_id, is_active, expires_at')
    .eq('id', sessionId)
    .limit(1);
  if (error) throw error;
  const data = rows?.[0];

  const active =
    !!data &&
    data.user_id === userId &&
    data.is_active === true &&
    (!data.expires_at || new Date(data.expires_at).getTime() > Date.now());

  if (active) recentlyActive.set(sessionId, { userId, checkedAt: Date.now() });
  else recentlyActive.delete(sessionId);
  return active;
}

/** Signs out one session (logout). */
export async function revokeSession(sessionId: string, userId: string): Promise<void> {
  forget((id) => id === sessionId);
  const { error } = await supabaseAdmin
    .from('user_sessions')
    .update({ is_active: false })
    .eq('id', sessionId)
    .eq('user_id', userId);
  if (error) throw error;
}

/** Signs out all of a user's sessions, optionally keeping the current one. */
export async function revokeUserSessions(userId: string, { except }: { except?: string } = {}): Promise<void> {
  forget((id, owner) => owner === userId && id !== except);
  let query = supabaseAdmin.from('user_sessions').update({ is_active: false }).eq('user_id', userId).eq('is_active', true);
  if (except) query = query.neq('id', except);
  const { error } = await query;
  if (error) throw error;
}
