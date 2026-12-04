import { NextRequest, NextResponse } from 'next/server';
import { loadGameForPlayer, conflict } from '@/lib/server/playerGame';
import { createRematch, rematchBlocker } from '@/lib/server/rematch';

/** POST: accept the opponent's rematch offer and start the new game. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ gameId: string }> }) {
  const { gameId } = await params;
  const loaded = await loadGameForPlayer(request, gameId);
  if (!loaded.ok) return loaded.response;
  const { game, opponentId } = loaded.value;

  const blocker = rematchBlocker(game);
  if (blocker) return conflict(blocker);
  if (game.rematch_game_id) {
    return conflict('Rematch already started', { data: { gameId: game.rematch_game_id } });
  }
  if (!opponentId || game.rematch_offered_by !== opponentId) {
    return conflict('No pending rematch offer from your opponent');
  }

  const result = await createRematch(game, opponentId);
  if (!result.ok) {
    return result.reason === 'offer-gone'
      ? conflict('The rematch offer is no longer open')
      : NextResponse.json({ success: false, error: 'Failed to start rematch' }, { status: 500 });
  }

  return NextResponse.json({ success: true, data: { gameId: result.gameId }, timestamp: Date.now() });
}
