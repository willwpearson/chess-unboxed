import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getAuthUserId } from '@/lib/server/authUser';
import { applyRankedResult } from '@/lib/server/applyGameResult';
import type { PieceColor } from '@/types/game';
import { createLogger } from '@/lib/logger';
import { gameLogContext } from '@/lib/server/gameLogContext';
import { readClock } from '@/lib/server/gameClock';
import { LAG_CREDIT_CAP_MS } from '@/lib/lagCompensation';

const log = createLogger('api/games/[gameId]/claim-timeout');

// Either player can call this once they observe (client-side, purely
// cosmetic ticking) that the opponent's clock has hit zero. The claim is
// only honored if the server's own elapsed-time computation from
// `last_move_at` agrees — a client can't force a timeout that hasn't
// actually happened. It also waits out the most lag credit the mover could
// still be given (LAG_CREDIT_CAP_MS), so a move already on its way that the
// move route would accept can't lose to a claim that arrives first.
export async function POST(request: NextRequest, { params }: { params: Promise<{ gameId: string }> }) {
  const { gameId } = await params;

  const userId = await getAuthUserId(request);
  if (!userId) {
    return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
  }

  const { data: game, error: fetchError } = await supabaseAdmin
    .from('games')
    .select('*')
    .eq('id', gameId)
    .single();

  if (fetchError || !game) {
    return NextResponse.json({ success: false, error: 'Game not found' }, { status: 404 });
  }

  if (game.white_player_id !== userId && game.black_player_id !== userId) {
    return NextResponse.json({ success: false, error: 'You are not a player in this game' }, { status: 403 });
  }

  if (game.status !== 'in_progress') {
    return NextResponse.json({ success: false, error: 'Game is not in progress' }, { status: 409 });
  }

  const now = Date.now();
  const toMove: PieceColor = (game.turn as PieceColor) || 'white';
  const clock = readClock(game, toMove, now);
  if (!clock) {
    return NextResponse.json({ success: false, error: 'This game has no time control' }, { status: 400 });
  }

  if (clock.remainingMs + LAG_CREDIT_CAP_MS > 0) {
    return NextResponse.json({ success: false, error: 'Opponent has not timed out' }, { status: 409 });
  }

  const winnerId = toMove === 'white' ? game.black_player_id : game.white_player_id;

  const { error: updateError } = await supabaseAdmin
    .from('games')
    .update({
      status: 'completed',
      winner_id: winnerId,
      ended_at: new Date(now).toISOString(),
    })
    .eq('id', gameId);

  if (updateError) {
    log.error('Failed to persist timeout claim', { err: updateError, ...gameLogContext(game) });
    return NextResponse.json({ success: false, error: 'Failed to claim timeout' }, { status: 500 });
  }

  await applyRankedResult(game, winnerId);

  return NextResponse.json({ success: true, data: { winnerId }, timestamp: now });
}
