'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Swords, UserPlus, Users, Check, X } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { inputClasses } from '@/components/ui/inputClasses';
import { timeControlLabel } from '@/lib/gameHistory';
import type { FriendUser } from '@/lib/friends';
import type { FriendsApi } from '@/hooks/useFriends';
import { PresenceDot, presenceLabel } from './PresenceDot';

function Name({ user }: { user: FriendUser }) {
  return (
    <Link href={`/profile/${encodeURIComponent(user.username)}`} className="font-medium text-fg hover:text-accent-primary truncate">
      {user.display_name}
    </Link>
  );
}

function AddFriendForm({ api }: { api: FriendsApi }) {
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = username.trim();
    if (!name) return;
    setBusy(true);
    const result = await api.sendRequest(name);
    setBusy(false);
    if (result.ok) {
      setUsername('');
      setMessage({
        ok: true,
        text: result.data?.status === 'accepted' ? `You and ${name} are now friends.` : `Friend request sent to ${name}.`,
      });
    } else {
      setMessage({ ok: false, text: result.error });
    }
  };

  return (
    <form onSubmit={submit} className="space-y-2">
      <label htmlFor="add-friend" className="block text-sm font-medium text-fg">
        Add a friend by username
      </label>
      <div className="flex gap-2">
        <input
          id="add-friend"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="username"
          autoComplete="off"
          className={inputClasses()}
        />
        <Button type="submit" disabled={busy || !username.trim()} className="gap-2 shrink-0">
          <UserPlus size={16} />
          {busy ? 'Sending…' : 'Add'}
        </Button>
      </div>
      {message && (
        <p role={message.ok ? 'status' : 'alert'} className={`text-sm ${message.ok ? 'text-status-success' : 'text-status-danger'}`}>
          {message.text}
        </p>
      )}
    </form>
  );
}

function FriendRow({ api, friendshipId, user, presence }: { api: FriendsApi } & FriendsApi['friends'][number]) {
  const [confirming, setConfirming] = useState(false);
  return (
    <li className="flex items-center gap-3 py-3">
      <PresenceDot presence={presence} />
      <div className="flex-1 min-w-0 flex flex-col">
        <Name user={user} />
        <span className="text-xs text-fg-muted">
          {presenceLabel(presence)} · {user.current_rating}
        </span>
      </div>
      {confirming ? (
        <>
          <span className="text-sm text-fg-secondary">Remove {user.display_name}?</span>
          <Button size="sm" variant="danger" onClick={() => api.remove(friendshipId)}>
            Remove
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
            Keep
          </Button>
        </>
      ) : (
        <>
          <Link
            href={`/play/unboxed/private?friend=${encodeURIComponent(user.username)}`}
            className="inline-flex items-center gap-1 text-sm font-medium text-accent-primary hover:underline"
          >
            <Swords size={16} />
            Challenge
          </Link>
          <Button size="sm" variant="ghost" onClick={() => setConfirming(true)} aria-label={`Remove ${user.display_name}`}>
            <X size={16} />
          </Button>
        </>
      )}
    </li>
  );
}

export interface FriendsPanelProps {
  api: FriendsApi;
  /** Called with the new game id after accepting a challenge. */
  onGameStart: (gameId: string) => void;
}

export function FriendsPanel({ api, onGameStart }: FriendsPanelProps) {
  const [challengeError, setChallengeError] = useState<string | null>(null);

  const acceptChallenge = async (inviteCode: string) => {
    setChallengeError(null);
    const result = await api.acceptChallenge(inviteCode);
    if (result.ok && result.data) onGameStart(result.data.gameId);
    else if (!result.ok) {
      setChallengeError(result.error);
      api.refresh();
    }
  };

  return (
    <div className="space-y-6">
      {api.challenges.length > 0 && (
        <Card className="p-6 border-accent-primary">
          <h2 className="text-lg font-bold text-fg mb-3 flex items-center gap-2">
            <Swords size={20} className="text-accent-primary" /> Challenges
          </h2>
          <ul className="divide-y divide-border-subtle">
            {api.challenges.map((c) => (
              <li key={c.lobbyId} className="flex items-center gap-3 py-3">
                <div className="flex-1 min-w-0">
                  <Name user={c.from} />{' '}
                  <span className="text-sm text-fg-secondary">
                    challenged you · {timeControlLabel(c.initial_time_sec, c.increment_sec) ?? 'Untimed'}
                  </span>
                </div>
                <Button size="sm" onClick={() => acceptChallenge(c.inviteCode)}>
                  Play
                </Button>
                <Button size="sm" variant="ghost" onClick={() => api.declineChallenge(c.lobbyId)}>
                  Decline
                </Button>
              </li>
            ))}
          </ul>
          {challengeError && (
            <p role="alert" className="text-sm text-status-danger mt-2">
              {challengeError}
            </p>
          )}
        </Card>
      )}

      <Card className="p-6 space-y-6">
        <AddFriendForm api={api} />

        {api.incoming.length > 0 && (
          <section>
            <h2 className="text-sm font-semibold text-fg-secondary uppercase tracking-wide mb-2">Friend requests</h2>
            <ul className="divide-y divide-border-subtle">
              {api.incoming.map((r) => (
                <li key={r.friendshipId} className="flex items-center gap-3 py-3">
                  <div className="flex-1 min-w-0">
                    <Name user={r.user} />
                  </div>
                  <Button size="sm" className="gap-1" onClick={() => api.accept(r.friendshipId)}>
                    <Check size={14} /> Accept
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => api.remove(r.friendshipId)}>
                    Decline
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {api.outgoing.length > 0 && (
          <section>
            <h2 className="text-sm font-semibold text-fg-secondary uppercase tracking-wide mb-2">Sent requests</h2>
            <ul className="divide-y divide-border-subtle">
              {api.outgoing.map((r) => (
                <li key={r.friendshipId} className="flex items-center gap-3 py-3">
                  <div className="flex-1 min-w-0">
                    <Name user={r.user} /> <span className="text-sm text-fg-muted">· waiting</span>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => api.remove(r.friendshipId)}>
                    Cancel
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <h2 className="text-sm font-semibold text-fg-secondary uppercase tracking-wide mb-2 flex items-center gap-2">
            <Users size={16} /> Friends {api.friends.length > 0 && `(${api.friends.length})`}
          </h2>
          {api.error && (
            <p role="alert" className="text-sm text-status-danger">
              {api.error}
            </p>
          )}
          {api.loading ? (
            <p className="text-sm text-fg-muted">Loading friends…</p>
          ) : api.friends.length === 0 ? (
            <p className="text-sm text-fg-muted">No friends yet. Add someone by their username above.</p>
          ) : (
            <ul className="divide-y divide-border-subtle">
              {api.friends.map((f) => (
                <FriendRow key={f.friendshipId} api={api} {...f} />
              ))}
            </ul>
          )}
        </section>
      </Card>
    </div>
  );
}
