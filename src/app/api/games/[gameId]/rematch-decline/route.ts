import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { loadGameForPlayer, conflict } from '@/lib/server/playerGame';
import { createLogger } from '@/lib/logger';
import { gameLogContext } from '@/lib/server/gameLogContext';

const log = createLogger('api/games/[gameId]/rematch-decline');

/** POST: decline the opponent's rematch offer. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ gameId: string }> }) {
  const { gameId } = await params;
  const loaded = await loadGameForPlayer(request, gameId);
  if (!loaded.ok) return loaded.response;
  const { game, opponentId } = loaded.value;

  if (!opponentId || game.rematch_offered_by !== opponentId || game.rematch_game_id) {
    return conflict('No pending rematch offer from your opponent');
  }

  const { error } = await supabaseAdmin
    .from('games')
    .update({ rematch_offered_by: null })
    .eq('id', gameId)
    .eq('rematch_offered_by', opponentId)
    .is('rematch_game_id', null);

  if (error) {
    log.error('Failed to decline rematch', { err: error, ...gameLogContext(game) });
    return NextResponse.json({ success: false, error: 'Failed to decline rematch' }, { status: 500 });
  }

  return NextResponse.json({ success: true, timestamp: Date.now() });
}
