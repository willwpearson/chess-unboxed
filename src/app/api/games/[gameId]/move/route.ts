import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase';
import { loadGameManager, GameReplayError, GameRow } from '@/lib/server/gameSession';
import { getAuthUserId } from '@/lib/server/authUser';
import { applyRankedResult } from '@/lib/server/applyGameResult';
import type { PieceColor } from '@/types/game';
import { createLogger } from '@/lib/logger';
import { gameLogContext } from '@/lib/server/gameLogContext';
import { readClock } from '@/lib/gameClock';
import { lagCreditMs } from '@/lib/lagCompensation';

const log = createLogger('api/games/[gameId]/move');

const moveSchema = z.object({
  from: z.string().min(2).max(3),
  to: z.string().min(2).max(3),
  promotion: z.enum(['queen', 'rook', 'bishop', 'knight']).optional(),
  // The client's measured round-trip time, for lag compensation. Untrusted:
  // lagCreditMs caps what it can be worth.
  rttMs: z.number().int().nonnegative().max(60_000).optional(),
});

export async function POST(request: NextRequest, { params }: { params: Promise<{ gameId: string }> }) {
  const { gameId } = await params;

  const userId = await getAuthUserId(request);
  if (!userId) {
    return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
  }

  let body;
  try {
    body = moveSchema.parse(await request.json());
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ success: false, error: err.errors[0].message }, { status: 400 });
    }
    return NextResponse.json({ success: false, error: 'Invalid request body' }, { status: 400 });
  }

  const { data: row, error: fetchError } = await supabaseAdmin
    .from('games')
    .select('*')
    .eq('id', gameId)
    .single();

  if (fetchError || !row) {
    return NextResponse.json({ success: false, error: 'Game not found' }, { status: 404 });
  }

  const game = row as GameRow & Record<string, any>;

  if (game.mode === 'bot') {
    return NextResponse.json(
      { success: false, error: 'Bot games are not driven through this endpoint' },
      { status: 400 }
    );
  }

  let myColor: PieceColor;
  if (game.white_player_id === userId) {
    myColor = 'white';
  } else if (game.black_player_id === userId) {
    myColor = 'black';
  } else {
    return NextResponse.json({ success: false, error: 'You are not a player in this game' }, { status: 403 });
  }

  if (game.status !== 'in_progress') {
    return NextResponse.json({ success: false, error: 'Game is not in progress' }, { status: 409 });
  }

  const currentTurn: PieceColor = (game.turn as PieceColor) || 'white';
  if (currentTurn !== myColor) {
    return NextResponse.json({ success: false, error: 'Not your turn' }, { status: 409 });
  }

  // Server-authoritative clock check: has the mover already run out of time
  // since the last move, after crediting back their (capped) network lag?
  const incrementSec: number | null = game.increment_sec ?? null;
  const now = Date.now();
  const clock = readClock(game, myColor, now);
  let remainingMs: number | null = null;

  if (clock) {
    remainingMs = clock.remainingMs + lagCreditMs(body.rttMs, clock.elapsedMs);

    if (remainingMs <= 0) {
      const winnerId = myColor === 'white' ? game.black_player_id : game.white_player_id;
      await supabaseAdmin
        .from('games')
        .update({
          status: 'completed',
          winner_id: winnerId,
          ended_at: new Date(now).toISOString(),
        })
        .eq('id', gameId);

      await applyRankedResult(game, winnerId);

      return NextResponse.json({ success: false, error: 'Your time has expired' }, { status: 409 });
    }
  }

  let manager;
  try {
    manager = loadGameManager(game);
  } catch (err) {
    if (err instanceof GameReplayError) {
      log.error('Game replay failed', { err, ...gameLogContext(game) });
      return NextResponse.json({ success: false, error: 'Game state could not be reconstructed' }, { status: 500 });
    }
    throw err;
  }

  const result = manager.makeMove(body.from as any, body.to as any, body.promotion as any);

  if (!result.isValid) {
    return NextResponse.json({ success: false, error: result.error || 'Invalid move' }, { status: 400 });
  }

  const state = manager.getGameState();
  const nextTurn = manager.getCurrentPlayer();

  const update: Record<string, any> = {
    moves: state.moves,
    turn: nextTurn,
    fen: manager.getFEN(),
    last_move_at: new Date(now).toISOString(),
    [`${myColor}_last_seen_at`]: new Date(now).toISOString(),
  };

  if (remainingMs != null && incrementSec != null) {
    const newRemaining = remainingMs + incrementSec * 1000;
    if (myColor === 'white') {
      update.white_time_ms = newRemaining;
    } else {
      update.black_time_ms = newRemaining;
    }
  }

  if (result.gameEnd) {
    update.status = 'completed';
    update.ended_at = new Date(now).toISOString();
    if (result.gameEnd.result === 'white-wins') {
      update.winner_id = game.white_player_id;
    } else if (result.gameEnd.result === 'black-wins') {
      update.winner_id = game.black_player_id;
    }
  }

  const { error: updateError } = await supabaseAdmin.from('games').update(update).eq('id', gameId);
  if (updateError) {
    log.error('Failed to persist move', { err: updateError, attempted: body, ...gameLogContext(game) });
    return NextResponse.json({ success: false, error: 'Failed to persist move' }, { status: 500 });
  }

  if (result.gameEnd) {
    await applyRankedResult(game, update.winner_id ?? null);
  }

  return NextResponse.json({
    success: true,
    data: {
      move: result.move,
      gameEnd: result.gameEnd,
      turn: nextTurn,
      fen: update.fen,
      // The new clock, so the mover's view can re-sync without waiting for
      // Realtime (which dev mode doesn't have).
      clock: {
        white_time_ms: update.white_time_ms ?? game.white_time_ms ?? null,
        black_time_ms: update.black_time_ms ?? game.black_time_ms ?? null,
        last_move_at: update.last_move_at,
      },
    },
    timestamp: now,
  });
}
