'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FriendsData } from '@/lib/friends';
import { createLogger } from '@/lib/logger';

const log = createLogger('hooks/useFriends');

/** How often the list refreshes; it also keeps the viewer's own status fresh. */
export const FRIENDS_POLL_MS = 30 * 1000;

const EMPTY: FriendsData = { friends: [], incoming: [], outgoing: [], challenges: [] };

type Result<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

async function call<T>(url: string, init?: RequestInit): Promise<Result<T>> {
  try {
    const response = await fetch(url, {
      credentials: 'include',
      ...init,
      headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    });
    const body = await response.json();
    if (!body.success) return { ok: false, error: body.error || 'Something went wrong' };
    return { ok: true, data: body.data as T };
  } catch (err) {
    log.warn('Friends request failed', { err, url });
    return { ok: false, error: 'Network error. Please try again.' };
  }
}

/**
 * The signed-in user's friends, requests and incoming challenges, refreshed
 * every FRIENDS_POLL_MS while the tab is visible, plus the actions on them.
 * Every action refreshes the list when it succeeds.
 */
export function useFriends({ pollMs = FRIENDS_POLL_MS, enabled = true } = {}) {
  const [data, setData] = useState<FriendsData>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  const refresh = useCallback(async () => {
    const result = await call<FriendsData>('/api/friends');
    if (!mounted.current) return;
    if (result.ok) {
      setData(result.data ?? EMPTY);
      setError(null);
    } else {
      setError(result.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    mounted.current = true;
    if (!enabled) return;
    refresh();
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') refresh();
    }, pollMs);
    return () => {
      mounted.current = false;
      clearInterval(timer);
    };
  }, [enabled, pollMs, refresh]);

  const thenRefresh = useCallback(
    async <T>(result: Promise<Result<T>>): Promise<Result<T>> => {
      const r = await result;
      if (r.ok) await refresh();
      return r;
    },
    [refresh]
  );

  return {
    ...data,
    loading,
    error,
    refresh,
    sendRequest: (username: string) =>
      thenRefresh(call<{ status: 'pending' | 'accepted' }>('/api/friends', { method: 'POST', body: JSON.stringify({ username }) })),
    accept: (friendshipId: string) => thenRefresh(call(`/api/friends/${friendshipId}/accept`, { method: 'POST' })),
    /** Unfriend, cancel a sent request, or decline a received one. */
    remove: (friendshipId: string) => thenRefresh(call(`/api/friends/${friendshipId}`, { method: 'DELETE' })),
    /** Join a friend's challenge; resolves with the new game's id. */
    acceptChallenge: (inviteCode: string) =>
      call<{ gameId: string }>('/api/lobbies/join', { method: 'POST', body: JSON.stringify({ code: inviteCode }) }),
    declineChallenge: (lobbyId: string) => thenRefresh(call(`/api/lobbies/${lobbyId}/cancel`, { method: 'POST' })),
  };
}

export type FriendsApi = ReturnType<typeof useFriends>;
