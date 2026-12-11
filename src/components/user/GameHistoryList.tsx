'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { History } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { RatingDelta } from '@/components/ui/RatingDelta';
import { timeControlLabel, type GameHistoryEntry, type GameOutcome } from '@/lib/gameHistory';
import { createLogger } from '@/lib/logger';

const log = createLogger('components/user/GameHistoryList');

const OUTCOME_BADGE: Record<GameOutcome, { label: string; variant: 'success' | 'danger' | 'default' | 'outline' }> = {
  win: { label: 'Won', variant: 'success' },
  loss: { label: 'Lost', variant: 'danger' },
  draw: { label: 'Draw', variant: 'default' },
  aborted: { label: 'Aborted', variant: 'outline' },
};

const MODE_LABEL: Record<string, string> = {
  ranked: 'Ranked',
  casual: 'Casual',
  private: 'Private',
  bot: 'Bot',
};

interface HistoryPage {
  games: GameHistoryEntry[];
  nextCursor: string | null;
  hidden: boolean;
}

function GameRow({ game }: { game: GameHistoryEntry }) {
  const outcome = OUTCOME_BADGE[game.outcome];
  const tc = timeControlLabel(game.initial_time_sec, game.increment_sec);
  const date = new Date(game.ended_at ?? game.created_at).toLocaleDateString();

  return (
    <li>
      <Link
        href={`/game/${game.id}/replay`}
        className="flex items-center gap-3 px-3 py-3 rounded-lg hover:bg-surface-hover transition-colors"
      >
        <Badge variant={outcome.variant} size="sm" className="w-16 justify-center">
          {outcome.label}
        </Badge>
        <span
          className={`w-3 h-3 rounded-full border border-border-subtle ${game.color === 'white' ? 'bg-white' : 'bg-neutral-900'}`}
          title={`Played as ${game.color}`}
        />
        <span className="flex-1 min-w-0 truncate text-fg">
          vs {game.opponent ? game.opponent.display_name : game.mode === 'bot' ? 'Bot' : 'Unknown player'}
        </span>
        <span className="hidden sm:inline text-xs text-fg-muted">
          {[MODE_LABEL[game.mode] ?? game.mode, tc].filter(Boolean).join(' · ')}
        </span>
        <span className="hidden sm:inline text-xs text-fg-muted tabular-nums">{Math.ceil(game.move_count / 2)} moves</span>
        {game.rating_change != null && <RatingDelta delta={game.rating_change} showZero />}
        <span className="text-xs text-fg-muted tabular-nums">{date}</span>
      </Link>
    </li>
  );
}

/** A player's finished games, newest first, each linking to its replay. */
export function GameHistoryList({ username }: { username: string }) {
  const [games, setGames] = useState<GameHistoryEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (before: string | null) => {
      setLoading(true);
      setError(null);
      try {
        const query = before ? `?before=${encodeURIComponent(before)}` : '';
        const response = await fetch(`/api/users/profile/${encodeURIComponent(username)}/games${query}`, {
          credentials: 'include',
        });
        const body: { success: boolean; data?: HistoryPage; error?: string } = await response.json();
        if (!body.success || !body.data) throw new Error(body.error || 'Failed to load games');
        const page = body.data;
        setGames((prev) => (before ? [...prev, ...page.games] : page.games));
        setNextCursor(page.nextCursor);
        setHidden(page.hidden);
      } catch (err) {
        log.warn('Failed to load game history', { err });
        setError('Could not load games.');
      } finally {
        setLoading(false);
      }
    },
    [username]
  );

  useEffect(() => {
    load(null);
  }, [load]);

  return (
    <Card className="p-6">
      <div className="flex items-center gap-3 mb-4">
        <History size={24} className="text-accent-primary" />
        <h2 className="text-xl font-bold text-fg">Recent Games</h2>
      </div>

      {hidden && <p className="text-fg-muted text-sm">This player&apos;s games are private.</p>}

      {!hidden && games.length === 0 && !loading && !error && (
        <p className="text-fg-muted text-sm">No finished games yet.</p>
      )}

      {games.length > 0 && <ul className="divide-y divide-border-subtle">{games.map((g) => <GameRow key={g.id} game={g} />)}</ul>}

      {error && (
        <p className="text-sm text-status-danger mt-3" role="alert">
          {error}{' '}
          <button className="underline" onClick={() => load(games.length ? nextCursor : null)}>
            Try again
          </button>
        </p>
      )}

      {loading && <p className="text-sm text-fg-muted mt-3">Loading games…</p>}

      {!loading && nextCursor && !error && (
        <div className="mt-4 flex justify-center">
          <Button variant="secondary" size="sm" onClick={() => load(nextCursor)}>
            Load more
          </Button>
        </div>
      )}
    </Card>
  );
}
