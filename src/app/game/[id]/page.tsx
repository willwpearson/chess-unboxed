'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Header } from '@/components/layout/Header';
import { Footer } from '@/components/layout/Footer';
import { ChessBoard } from '@/components/game/ChessBoard';
import { MoveHistory } from '@/components/game/MoveHistory';
import { GameInfo } from '@/components/game/GameInfo';
import { GameOverModal } from '@/components/game/GameOverModal';
import { ChessMove } from '@/types/game';
import { useGameStore } from '@/store/gameStore';
import { pgnInfoForGame } from '@/lib/wrapNotation';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { LoadingSpinner } from '@/components/ui/Loading';
import { ArrowLeft, Users } from 'lucide-react';
import { createLogger } from '@/lib/logger';
import { RematchControls } from '@/components/game/RematchControls';
import { rematchStatus } from '@/lib/gameOffers';
import { GameChat } from '@/components/game/GameChat';
import { useGameChat } from '@/hooks/useGameChat';
import { useGameClock } from '@/hooks/useGameClock';

const log = createLogger('game/[id]');

export default function MultiplayerGamePage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const {
    currentGame,
    myColor,
    drawOfferedBy,
    myRatingResult,
    rematchOfferedBy,
    rematchGameId,
    drawDeclined,
    rematchDeclined,
    initializeMultiplayerGame,
    unsubscribeFromGame,
    makeMove,
    resignGame,
    offerDraw,
    acceptDraw,
    declineDraw,
    offerRematch,
    acceptRematch,
    declineRematch,
    getCurrentFEN,
    clock,
    serverOffsetMs,
    claimTimeout,
  } = useGameStore();

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const chat = useGameChat(params.id);
  const clockTimes = useGameClock(clock, { serverOffsetMs, onFlag: claimTimeout });
  const [showGameOverModal, setShowGameOverModal] = useState(false);
  const prevStatusRef = useRef(currentGame?.status);

  useEffect(() => {
    if (currentGame?.status === 'finished' && prevStatusRef.current !== 'finished') {
      setShowGameOverModal(true);
    }
    prevStatusRef.current = currentGame?.status;
  }, [currentGame?.status]);

  useEffect(() => {
    if (authLoading) return;
    if (!isAuthenticated || !user) {
      router.push('/login');
      return;
    }

    let cancelled = false;
    // A rematch reuses this page with a new id, so reset per-game UI.
    setShowGameOverModal(false);
    initializeMultiplayerGame(params.id, user.id).then((success) => {
      if (cancelled) return;
      setStatus(success ? 'ready' : 'error');
    });

    return () => {
      cancelled = true;
      unsubscribeFromGame();
    };
  }, [authLoading, isAuthenticated, user, params.id, initializeMultiplayerGame, unsubscribeFromGame]);

  // Both players land here when either side's accept creates the rematch.
  useEffect(() => {
    if (rematchGameId && rematchGameId !== params.id) {
      router.push(`/game/${rematchGameId}`);
    }
  }, [rematchGameId, params.id, router]);

  const handleMove = async (move: ChessMove) => {
    try {
      const success = await makeMove(move.from, move.to, move.promotion);
      if (!success) {
        log.warn('Move rejected');
      }
    } catch (error) {
      log.error('Error making move', { err: error });
    }
  };

  const handleResign = () => {
    if (confirm('Are you sure you want to resign?')) {
      resignGame();
    }
  };

  const handleOfferDraw = () => {
    if (confirm('Do you want to offer a draw?')) {
      offerDraw();
    }
  };

  if (authLoading || status === 'loading') {
    return (
      <>
        <Header />
        <main className="flex-1 min-h-screen flex items-center justify-center bg-surface-base">
          <LoadingSpinner size="lg" />
        </main>
        <Footer />
      </>
    );
  }

  if (status === 'error' || !currentGame || !myColor) {
    return (
      <>
        <Header />
        <main className="flex-1 min-h-screen flex items-center justify-center bg-surface-base">
          <Card className="p-8 text-center max-w-md">
            <p className="text-status-danger mb-4">Couldn&apos;t load this game.</p>
            <Button onClick={() => router.push('/dashboard')}>Back to Dashboard</Button>
          </Card>
        </main>
        <Footer />
      </>
    );
  }

  const opponentOffered = drawOfferedBy !== null && drawOfferedBy !== myColor;
  const isFinished = currentGame.status === 'finished';
  const rematch = {
    status: rematchStatus({ drawOfferedBy, rematchOfferedBy, rematchGameId }, myColor, rematchDeclined),
    onOffer: () => offerRematch(),
    onAccept: () => acceptRematch(),
    onDecline: () => declineRematch(),
  };

  return (
    <div className="min-h-screen bg-surface-base">
      <div className="bg-surface-raised border-b border-border-subtle">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center min-h-16 py-2 gap-2">
            <div className="justify-self-start">
              <button
                onClick={() => router.push('/dashboard')}
                className="flex items-center space-x-2 px-3 py-2 text-sm text-fg-secondary hover:text-fg transition-colors"
              >
                <ArrowLeft size={16} />
                <span>Leave</span>
              </button>
            </div>

            <div className="justify-self-center text-center">
              <h1 className="text-lg font-semibold text-fg flex items-center justify-center flex-wrap gap-x-2 gap-y-1">
                <Users size={18} />
                <span>You are {myColor === 'white' ? 'White' : 'Black'}</span>
                <Badge variant="info" size="sm">Unboxed</Badge>
              </h1>
            </div>

            <div />
          </div>
        </div>
      </div>

      {opponentOffered && !isFinished && (
        <div className="bg-accent-primary/10 border-b border-accent-primary/20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-center gap-4">
            <span className="text-sm text-fg">Your opponent offered a draw.</span>
            <Button size="sm" onClick={() => acceptDraw()}>Accept</Button>
            <Button size="sm" variant="outline" onClick={() => declineDraw()}>Decline</Button>
          </div>
        </div>
      )}

      {drawDeclined && !isFinished && (
        <div className="bg-surface-raised border-b border-border-subtle" role="status">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 text-center text-sm text-fg-secondary">
            Your opponent declined the draw.
          </div>
        </div>
      )}

      {isFinished && !showGameOverModal && (
        <div className="bg-surface-raised border-b border-border-subtle">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex justify-center">
            <RematchControls {...rematch} />
          </div>
        </div>
      )}

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <div className="flex flex-col lg:flex-row gap-6">
          <div className="flex-1 flex justify-center items-start">
            <div className="w-full max-w-2xl">
              <ChessBoard
                position={currentGame.position.board}
                fen={getCurrentFEN() || undefined}
                gameVariant="unboxed"
                onMove={handleMove}
                onResign={handleResign}
                onOfferDraw={handleOfferDraw}
                currentPlayer={currentGame.position.turn}
                isPlayerTurn={currentGame.position.turn === myColor && currentGame.status === 'active'}
                showCoordinates
                boardTheme="classic"
              />
            </div>
          </div>

          <div className="w-full lg:w-80 space-y-4">
            <GameInfo
              game={currentGame}
              timeControl={
                clock?.initial_time_sec != null && clock.increment_sec != null
                  ? { initialTime: clock.initial_time_sec, increment: clock.increment_sec }
                  : undefined
              }
              whiteTimeRemaining={clockTimes ? Math.ceil(clockTimes.white / 1000) : undefined}
              blackTimeRemaining={clockTimes ? Math.ceil(clockTimes.black / 1000) : undefined}
            />
            <MoveHistory
              moves={currentGame.moves}
              isWraparoundMode={true}
              gameInfo={pgnInfoForGame(currentGame)}
            />
            {user && <GameChat chat={chat} myUserId={user.id} />}
          </div>
        </div>
      </div>

      <GameOverModal
        isOpen={showGameOverModal}
        onClose={() => setShowGameOverModal(false)}
        result={currentGame.result}
        endReason={currentGame.endReason}
        perspective={myColor}
        ratingResult={myRatingResult}
        rematch={rematch}
        onNewGame={() => router.push('/dashboard')}
      />
    </div>
  );
}
