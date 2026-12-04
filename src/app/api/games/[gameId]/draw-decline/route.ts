import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { loadGameForPlayer, conflict } from '@/lib/server/playerGame';
import { createLogger } from '@/lib/logger';
import { gameLogContext } from '@/lib/server/gameLogContext';

const log = createLogger('api/games/[gameId]/draw-decline');

/** POST: decline the opponent's standing draw offer. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ gameId: string }> }) {
  const { gameId } = await params;
  const loaded = await loadGameForPlayer(request, gameId);
  if (!loaded.ok) return loaded.response;
  const { game, userId } = loaded.value;

  if (game.status !== 'in_progress') {
    return conflict('Game is not in progress');
  }
  if (!game.draw_offered_by || game.draw_offered_by === userId) {
    return conflict('No pending draw offer from your opponent');
  }

  const { error } = await supabaseAdmin
    .from('games')
    .update({ draw_offered_by: null })
    .eq('id', gameId)
    .eq('draw_offered_by', game.draw_offered_by);

  if (error) {
    log.error('Failed to decline draw', { err: error, ...gameLogContext(game) });
    return NextResponse.json({ success: false, error: 'Failed to decline draw' }, { status: 500 });
  }

  return NextResponse.json({ success: true, timestamp: Date.now() });
}
