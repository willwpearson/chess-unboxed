'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Header } from '@/components/layout/Header';
import { Card } from '@/components/ui/Card';
import { LoadingSpinner } from '@/components/ui/Loading';
import { ChessBoard } from '@/components/game/ChessBoard';
import { MoveHistory } from '@/components/game/MoveHistory';
import { ReplayControls } from '@/components/game/ReplayControls';
import { useReplayCursor } from '@/hooks/useReplayCursor';
import { buildGameReplay } from '@/lib/gameReplay';
import { timeControlLabel, type PlayerSummary } from '@/lib/gameHistory';
import { createLogger } from '@/lib/logger';
import type { ChessMove, PieceColor } from '@/types/game';

const log = createLogger('game/[id]/replay');

interface ReplayGame {
  id: string;
  created_at: string;
  ended_at: string | null;
  mode: string;
  status: string;
  white_player_id: string | null;
  black_player_id: string | null;
  winner_id: string | null;
  moves: ChessMove[];
  initial_time_sec: number | null;
  increment_sec: number | null;
}

function resultText(game: ReplayGame): string {
  if (game.status === 'in_progress') return 'In progress';
  if (game.winner_id) return game.winner_id === game.white_player_id ? 'White won' : 'Black won';
  return game.status === 'abandoned' ? 'Aborted' : 'Draw';
}

function PlayerName({ player, fallback }: { player?: PlayerSummary; fallback: string }) {
  if (!player) return <span className="text-fg">{fallback}</span>;
  return (
    <Link href={`/profile/${player.username}`} className="text-fg font-semibold hover:text-accent-primary">
      {player.display_name}
    </Link>
  );
}

export default function GameReplayPage() {
  const { id } = useParams<{ id: string }>();
  const [game, setGame] = useState<ReplayGame | null>(null);
  const [players, setPlayers] = useState<Record<string, PlayerSummary>>({});
  const [error, setError] = useState<string | null>(null);
  const [orientation, setOrientation] = useState<PieceColor>('white');

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/games?id=${encodeURIComponent(id)}`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok || !body.game) throw new Error(body.error || 'Game not found');
        if (cancelled) return;
        setGame(body.game);
        setPlayers(body.players ?? {});
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load game');
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const replay = useMemo(() => {
    if (!game) return null;
    try {
      return buildGameReplay(game.moves ?? []);
    } catch (err) {
      log.error('Stored game does not replay', { err, gameId: game.id });
      return null;
    }
  }, [game]);

  const total = replay ? replay.sans.length : 0;
  // Open on the final position: that's usually what you want to see first.
  const cursor = useReplayCursor(total, { startAt: 'end' });

  const body = (() => {
    if (error) {
      return (
        <Card className="p-8 text-center max-w-md mx-auto">
          <h1 className="text-2xl font-bold text-fg mb-2">Game not found</h1>
          <p className="text-fg-secondary">{error}</p>
        </Card>
      );
    }
    if (!game) {
      return (
        <div className="flex justify-center py-24">
          <LoadingSpinner size="lg" />
        </div>
      );
    }
    if (!replay) {
      return (
        <Card className="p-8 text-center max-w-md mx-auto">
          <h1 className="text-2xl font-bold text-fg mb-2">Can&apos;t replay this game</h1>
          <p className="text-fg-secondary">Its moves don&apos;t replay under the current rules.</p>
        </Card>
      );
    }

    const white = game.white_player_id ? players[game.white_player_id] : undefined;
    const black = game.black_player_id ? players[game.black_player_id] : undefined;
    const fallback = (id: string | null) => (id ? 'Unknown player' : 'Bot');
    const tc = timeControlLabel(game.initial_time_sec, game.increment_sec);

    return (
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-4">
          <ChessBoard
            position={replay.boards[cursor.ply]}
            gameVariant="unboxed"
            onMove={() => {}}
            currentPlayer={replay.turns[cursor.ply]}
            isPlayerTurn={false}
            showActionButtons={false}
            showTurnIndicator={false}
            orientation={orientation}
          />
          <ReplayControls
            cursor={cursor}
            onFlip={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
          />
        </div>
        <div className="flex flex-col gap-4">
          <Card className="p-4 space-y-1">
            <p>
              <PlayerName player={white} fallback={fallback(game.white_player_id)} />{' '}
              <span className="text-fg-muted">vs</span>{' '}
              <PlayerName player={black} fallback={fallback(game.black_player_id)} />
            </p>
            <p className="text-sm text-fg-secondary" data-testid="replay-result">
              {resultText(game)}
            </p>
            <p className="text-xs text-fg-muted">
              {[game.mode, tc, new Date(game.ended_at ?? game.created_at).toLocaleDateString()]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </Card>
          <MoveHistory
            moves={game.moves}
            isWraparoundMode
            currentMoveIndex={cursor.ply - 1}
            onMoveClick={(index) => cursor.goTo(index + 1)}
          />
        </div>
      </div>
    );
  })();

  return (
    <>
      <Header />
      <main className="min-h-screen bg-surface-base">
        <div className="container mx-auto px-4 py-8">{body}</div>
      </main>
    </>
  );
}
