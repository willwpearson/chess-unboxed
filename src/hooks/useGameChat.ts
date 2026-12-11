'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CHAT_POLL_MS, defaultChatEnabled, normalizeChatMessage, type ChatMessage } from '@/lib/gameChat';
import { createLogger } from '@/lib/logger';

const log = createLogger('hooks/useGameChat');

const storageKey = (gameId: string) => `chat-enabled:${gameId}`;

function readStoredEnabled(gameId: string): boolean | null {
  try {
    const value = window.localStorage.getItem(storageKey(gameId));
    return value === null ? null : value === 'true';
  } catch {
    return null;
  }
}

/** Appends new messages, skipping any already held (a poll can overlap a send). */
function merge(existing: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const seen = new Set(existing.map((m) => m.id));
  const added = incoming.filter((m) => !seen.has(m.id));
  return added.length ? [...existing, ...added] : existing;
}

export interface GameChat {
  messages: ChatMessage[];
  /** False until the first load says whether the opponent is a friend. */
  ready: boolean;
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
  opponentIsFriend: boolean;
  send: (text: string) => Promise<boolean>;
  sending: boolean;
  error: string | null;
}

/**
 * Chat for one game. Starts on with friends and off with anyone else, unless
 * this player already chose for this game (remembered in localStorage).
 * While enabled and the tab is visible it polls for new messages; while
 * muted it neither polls nor sends.
 */
export function useGameChat(gameId: string, { pollMs = CHAT_POLL_MS } = {}): GameChat {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [ready, setReady] = useState(false);
  const [enabled, setEnabledState] = useState(false);
  const [opponentIsFriend, setOpponentIsFriend] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef<string | null>(null);

  useEffect(() => {
    latest.current = messages.length ? messages[messages.length - 1].created_at : null;
  }, [messages]);

  // First load: messages so far, and whether chat starts on.
  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setMessages([]);
    fetch(`/api/games/${gameId}/chat`, { credentials: 'include' })
      .then((r) => r.json())
      .then((body) => {
        if (cancelled || !body.success) return;
        const friend = Boolean(body.data.opponentIsFriend);
        setOpponentIsFriend(friend);
        setMessages(body.data.messages ?? []);
        setEnabledState(readStoredEnabled(gameId) ?? defaultChatEnabled(friend));
        setReady(true);
      })
      .catch((err) => log.warn('Failed to load chat', { err, gameId }));
    return () => {
      cancelled = true;
    };
  }, [gameId]);

  const poll = useCallback(async () => {
    const after = latest.current ? `?after=${encodeURIComponent(latest.current)}` : '';
    try {
      const body = await (await fetch(`/api/games/${gameId}/chat${after}`, { credentials: 'include' })).json();
      if (body.success) setMessages((prev) => merge(prev, body.data.messages ?? []));
    } catch (err) {
      log.warn('Chat poll failed', { err, gameId });
    }
  }, [gameId]);

  useEffect(() => {
    if (!ready || !enabled) return;
    poll(); // catch up straight away after unmuting
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') poll();
    }, pollMs);
    return () => clearInterval(timer);
  }, [ready, enabled, pollMs, poll]);

  const setEnabled = useCallback(
    (value: boolean) => {
      setEnabledState(value);
      try {
        window.localStorage.setItem(storageKey(gameId), String(value));
      } catch {
        // Private mode etc.: the choice just won't survive a reload.
      }
    },
    [gameId]
  );

  const send = useCallback(
    async (text: string) => {
      const body = normalizeChatMessage(text);
      if (!body || !enabled) return false;
      setSending(true);
      setError(null);
      try {
        const response = await fetch(`/api/games/${gameId}/chat`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ body }),
        });
        const result = await response.json();
        if (!result.success) {
          setError(result.error || 'Failed to send message');
          return false;
        }
        setMessages((prev) => merge(prev, [result.data.message]));
        return true;
      } catch (err) {
        log.warn('Failed to send chat message', { err, gameId });
        setError('Failed to send message');
        return false;
      } finally {
        setSending(false);
      }
    },
    [gameId, enabled]
  );

  return { messages, ready, enabled, setEnabled, opponentIsFriend, send, sending, error };
}
