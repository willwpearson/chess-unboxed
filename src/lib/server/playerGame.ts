import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getAuthUserId } from '@/lib/server/authUser';
import type { PieceColor } from '@/types/game';

/** A raw `games` row as returned by `select('*')`. */
export type GameRecord = { id: string } & Record<string, any>;

export interface PlayerGame {
  game: GameRecord;
  userId: string;
  myColor: PieceColor;
  /** Null only for a game that somehow has one seat empty. */
  opponentId: string | null;
}

/**
 * Shared preamble for /api/games/[gameId]/* actions: authenticate, load the
 * game, and check the caller is one of its two players. Returns either the
 * loaded context or the error response to send back as-is.
 */
export async function loadGameForPlayer(
  request: NextRequest,
  gameId: string
): Promise<{ ok: true; value: PlayerGame } | { ok: false; response: NextResponse }> {
  const userId = await getAuthUserId(request);
  if (!userId) {
    return { ok: false, response: NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 }) };
  }

  const { data: game, error } = await supabaseAdmin.from('games').select('*').eq('id', gameId).single();
  if (error || !game) {
    return { ok: false, response: NextResponse.json({ success: false, error: 'Game not found' }, { status: 404 }) };
  }

  let myColor: PieceColor;
  if (game.white_player_id === userId) {
    myColor = 'white';
  } else if (game.black_player_id === userId) {
    myColor = 'black';
  } else {
    return {
      ok: false,
      response: NextResponse.json({ success: false, error: 'You are not a player in this game' }, { status: 403 }),
    };
  }

  const opponentId = myColor === 'white' ? game.black_player_id : game.white_player_id;
  return { ok: true, value: { game, userId, myColor, opponentId } };
}

export function conflict(error: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ success: false, error, ...extra }, { status: 409 });
}
