'use client';

import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Volume2, VolumeX, Send } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { CHAT_MAX_LENGTH } from '@/lib/gameChat';
import { inputClasses } from '@/components/ui/inputClasses';
import type { GameChat as GameChatState } from '@/hooks/useGameChat';

export interface GameChatProps {
  chat: GameChatState;
  myUserId: string;
}

export function GameChat({ chat, myUserId }: GameChatProps) {
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [chat.messages.length, chat.enabled]);

  if (!chat.ready) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await chat.send(draft)) setDraft('');
  };

  return (
    <Card className="p-4">
      <div className="flex items-center justify-between mb-2">
        <h2 className="font-semibold text-fg flex items-center gap-2">
          <MessageSquare size={18} /> Chat
        </h2>
        {chat.enabled && (
          <IconButton size="sm" aria-label="Mute chat" onClick={() => chat.setEnabled(false)}>
            <VolumeX size={16} />
          </IconButton>
        )}
      </div>

      {!chat.enabled ? (
        <div className="text-sm text-fg-secondary space-y-2">
          <p>
            {chat.opponentIsFriend
              ? 'Chat is muted.'
              : "Chat is off for players who aren't your friends."}
          </p>
          <Button size="sm" variant="secondary" className="gap-2" onClick={() => chat.setEnabled(true)}>
            <Volume2 size={14} /> Turn on chat
          </Button>
        </div>
      ) : (
        <>
          <ol ref={listRef} className="h-48 overflow-y-auto space-y-1 text-sm mb-2" aria-label="Chat messages" aria-live="polite">
            {chat.messages.length === 0 && <li className="text-fg-muted">No messages yet.</li>}
            {chat.messages.map((m) => {
              const mine = m.sender_id === myUserId;
              return (
                <li key={m.id} className="break-words">
                  <span className={`font-semibold ${mine ? 'text-accent-primary' : 'text-fg'}`}>{mine ? 'You' : 'Opponent'}:</span>{' '}
                  <span className="text-fg-secondary">{m.body}</span>
                </li>
              );
            })}
          </ol>
          <form onSubmit={submit} className="flex gap-2">
            <input
              aria-label="Message"
              value={draft}
              maxLength={CHAT_MAX_LENGTH}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Say something…"
              className={`${inputClasses()} min-w-0 text-sm`}
            />
            <IconButton type="submit" aria-label="Send message" disabled={chat.sending || !draft.trim()}>
              <Send size={16} />
            </IconButton>
          </form>
          {chat.error && (
            <p role="alert" className="text-xs text-status-danger mt-1">
              {chat.error}
            </p>
          )}
        </>
      )}
    </Card>
  );
}
