import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase';
import { createLogger } from '@/lib/logger';

const log = createLogger('api/games');

// Games are public (anyone with a game id can watch or replay it), so this
// route needs no auth. It returns an explicit column list rather than '*' so
// a future sensitive column can't leak by default. Deliberately left out:
// white/black_last_seen_at (when each player was last online) and lobby_id.
const PUBLIC_GAME_COLUMNS = [
  'id',
  'created_at',
  'ended_at',
  'mode',
  'variant',
  'status',
  'white_player_id',
  'black_player_id',
  'winner_id',
  'moves',
  'turn',
  'time_control',
  'initial_time_sec',
  'increment_sec',
  'white_time_ms',
  'black_time_ms',
  'last_move_at',
  'draw_offered_by',
  'rematch_offered_by',
  'rematch_game_id',
  'rating_change_white',
  'rating_change_black',
].join(', ');

const PLAYER_GAMES_LIMIT = 50;

// Both params must be UUIDs: `player` goes into a PostgREST `.or()` filter
// string, and only a validated UUID is safe to interpolate there.
const querySchema = z
  .object({
    id: z.string().uuid('Invalid game id').optional(),
    player: z.string().uuid('Invalid player id').optional(),
  })
  .refine((q) => (q.id === undefined) !== (q.player === undefined), {
    message: 'Provide exactly one of id or player',
  });

/**
 * GET /api/games?id=<uuid>      one game
 * GET /api/games?player=<uuid>  that player's most recent games
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse({
    id: searchParams.get('id') ?? undefined,
    player: searchParams.get('player') ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.errors[0].message }, { status: 400 });
  }
  const { id: gameId, player: playerId } = parsed.data;

  try {
    if (gameId) {
      const { data: game, error } = await supabaseAdmin
        .from('games')
        .select(PUBLIC_GAME_COLUMNS)
        .eq('id', gameId)
        .single();

      if (error || !game) {
        return NextResponse.json({ error: 'Game not found' }, { status: 404 });
      }
      return NextResponse.json({ game });
    }

    const { data: games, error } = await supabaseAdmin
      .from('games')
      .select(PUBLIC_GAME_COLUMNS)
      .or(`white_player_id.eq.${playerId},black_player_id.eq.${playerId}`)
      .order('created_at', { ascending: false })
      .limit(PLAYER_GAMES_LIMIT);

    if (error) {
      log.error('Failed to fetch player games', { err: error, playerId });
      return NextResponse.json({ error: 'Failed to fetch games' }, { status: 500 });
    }
    return NextResponse.json({ games });
  } catch (error) {
    log.error('Error fetching games', { err: error, gameId, playerId });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
