import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { loadGameForPlayer, conflict } from '@/lib/server/playerGame';
import { createRematch, rematchBlocker } from '@/lib/server/rematch';
import { createLogger } from '@/lib/logger';
import { gameLogContext } from '@/lib/server/gameLogContext';

const log = createLogger('api/games/[gameId]/rematch-offer');

/**
 * POST: ask for a rematch. If the opponent has already asked, this accepts
 * their offer instead, so both players clicking "Rematch" starts the game.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ gameId: string }> }) {
  const { gameId } = await params;
  const loaded = await loadGameForPlayer(request, gameId);
  if (!loaded.ok) return loaded.response;
  const { game, userId, opponentId } = loaded.value;

  const blocker = rematchBlocker(game);
  if (blocker) return conflict(blocker);
  if (game.rematch_game_id) {
    return conflict('Rematch already started', { data: { gameId: game.rematch_game_id } });
  }

  if (opponentId && game.rematch_offered_by === opponentId) {
    const result = await createRematch(game, opponentId);
    if (!result.ok) {
      return result.reason === 'offer-gone'
        ? conflict('The rematch offer changed, please try again')
        : NextResponse.json({ success: false, error: 'Failed to start rematch' }, { status: 500 });
    }
    return NextResponse.json({ success: true, data: { gameId: result.gameId }, timestamp: Date.now() });
  }

  if (game.rematch_offered_by === userId) {
    return NextResponse.json({ success: true, data: { gameId: null }, timestamp: Date.now() });
  }

  const { error } = await supabaseAdmin
    .from('games')
    .update({ rematch_offered_by: userId })
    .eq('id', gameId)
    .is('rematch_game_id', null);

  if (error) {
    log.error('Failed to record rematch offer', { err: error, ...gameLogContext(game) });
    return NextResponse.json({ success: false, error: 'Failed to offer rematch' }, { status: 500 });
  }

  return NextResponse.json({ success: true, data: { gameId: null }, timestamp: Date.now() });
}
