import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase';
import { getAuthUserId } from '@/lib/server/authUser';
import { createLogger } from '@/lib/logger';
import { fetchPlayerSummaries } from '@/lib/server/playerSummaries';
import { gameOutcomeFor, type GameHistoryEntry } from '@/lib/gameHistory';
import type { PieceColor } from '@/types/game';

const log = createLogger('api/users/profile/[username]/games');

export const GAME_HISTORY_PAGE_SIZE = 20;

const HISTORY_COLUMNS = [
  'id',
  'created_at',
  'ended_at',
  'mode',
  'status',
  'white_player_id',
  'black_player_id',
  'winner_id',
  'moves',
  'time_control',
  'initial_time_sec',
  'increment_sec',
  'rating_change_white',
  'rating_change_black',
].join(', ');

const querySchema = z.object({
  // Signup doesn't restrict username characters, so neither can this. It's
  // only ever used in an .eq() filter, never interpolated into a query string.
  username: z.string().min(1).max(100),
  // Cursor: the created_at of the last game on the previous page.
  before: z.string().datetime({ offset: true }).optional(),
});

/**
 * GET /api/users/profile/[username]/games?before=<iso>
 * A player's finished games, newest first, a page at a time. A private
 * profile's history is only visible to its owner.
 */
export async function GET(request: NextRequest, context: { params: Promise<{ username: string }> }) {
  const { username } = await context.params;
  const parsed = querySchema.safeParse({
    username,
    before: request.nextUrl.searchParams.get('before') ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ success: false, error: parsed.error.errors[0].message }, { status: 400 });
  }
  const { before } = parsed.data;

  try {
    const { data: user, error: userError } = await supabaseAdmin
      .from('users')
      .select('id, profile_visibility')
      .eq('username', parsed.data.username)
      .eq('is_active', true)
      .single();
    if (userError || !user) {
      return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
    }

    if (user.profile_visibility === 'private' && (await getAuthUserId(request)) !== user.id) {
      return NextResponse.json({ success: true, data: { games: [], nextCursor: null, hidden: true } });
    }

    // user.id comes from our own database, so it's safe inside .or().
    let query = supabaseAdmin
      .from('games')
      .select(HISTORY_COLUMNS)
      .or(`white_player_id.eq.${user.id},black_player_id.eq.${user.id}`)
      .in('status', ['completed', 'abandoned'])
      .order('created_at', { ascending: false });
    if (before) query = query.lt('created_at', before);

    // One extra row tells us whether there's another page.
    const { data: rows, error: gamesError } = await query.limit(GAME_HISTORY_PAGE_SIZE + 1);
    if (gamesError) {
      log.error('Failed to load game history', { err: gamesError, userId: user.id });
      return NextResponse.json({ success: false, error: 'Failed to load games' }, { status: 500 });
    }

    const page = ((rows ?? []) as Array<Record<string, any>>).slice(0, GAME_HISTORY_PAGE_SIZE);
    const hasMore = (rows ?? []).length > GAME_HISTORY_PAGE_SIZE;

    const opponentIds = page.map((g) => (g.white_player_id === user.id ? g.black_player_id : g.white_player_id));
    const names = await fetchPlayerSummaries(opponentIds);

    const games: GameHistoryEntry[] = page.map((g) => {
      const color: PieceColor = g.white_player_id === user.id ? 'white' : 'black';
      const opponentId = color === 'white' ? g.black_player_id : g.white_player_id;
      return {
        id: g.id,
        created_at: g.created_at,
        ended_at: g.ended_at ?? null,
        mode: g.mode,
        time_control: g.time_control ?? null,
        initial_time_sec: g.initial_time_sec ?? null,
        increment_sec: g.increment_sec ?? null,
        color,
        opponent: opponentId ? names[opponentId] ?? null : null,
        outcome: gameOutcomeFor({ status: g.status, winner_id: g.winner_id ?? null }, user.id),
        rating_change: (color === 'white' ? g.rating_change_white : g.rating_change_black) ?? null,
        move_count: Array.isArray(g.moves) ? g.moves.length : 0,
      };
    });

    return NextResponse.json({
      success: true,
      data: { games, nextCursor: hasMore ? page[page.length - 1].created_at : null, hidden: false },
    });
  } catch (error) {
    log.error('Game history error', { err: error, username });
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
