import crypto from 'crypto';
import { supabaseAdmin } from '@/lib/supabase';
import { createLogger } from '@/lib/logger';
import { gameLogContext } from '@/lib/server/gameLogContext';
import type { GameRecord } from '@/lib/server/playerGame';

const log = createLogger('server/rematch');

/** Why a finished game can't be rematched, or null if it can. */
export function rematchBlocker(game: GameRecord): string | null {
  if (game.status === 'in_progress') return 'Game is still in progress';
  if (game.mode === 'bot') return 'Bot games have no online rematch';
  if (!game.white_player_id || !game.black_player_id) return 'Game is missing a player';
  return null;
}

/** The new game's row: same mode and time control, colours swapped, fresh clocks. */
export function buildRematchRow(game: GameRecord, newGameId: string, now = new Date()) {
  const initialTimeMs = game.initial_time_sec != null ? game.initial_time_sec * 1000 : null;
  return {
    id: newGameId,
    mode: game.mode,
    variant: game.variant ?? 'unboxed',
    white_player_id: game.black_player_id,
    black_player_id: game.white_player_id,
    status: 'in_progress',
    moves: [],
    time_control: game.time_control ?? null,
    initial_time_sec: game.initial_time_sec ?? null,
    increment_sec: game.increment_sec ?? null,
    white_time_ms: initialTimeMs,
    black_time_ms: initialTimeMs,
    turn: 'white',
    white_last_seen_at: now.toISOString(),
    black_last_seen_at: now.toISOString(),
  };
}

export type CreateRematchResult =
  | { ok: true; gameId: string }
  | { ok: false; reason: 'offer-gone' | 'error' };

/**
 * Accepts `offererId`'s standing rematch offer on `game` by creating the new
 * game and linking it. The link is a conditional update (offer still from
 * `offererId`, no rematch linked yet), so two accepts racing each other
 * produce exactly one rematch. The new game is inserted first because
 * rematch_game_id is a foreign key, and deleted again if the link loses.
 */
export async function createRematch(game: GameRecord, offererId: string): Promise<CreateRematchResult> {
  const newGameId = crypto.randomUUID();

  const { error: insertError } = await supabaseAdmin.from('games').insert(buildRematchRow(game, newGameId));
  if (insertError) {
    log.error('Failed to create rematch game', { err: insertError, ...gameLogContext(game) });
    return { ok: false, reason: 'error' };
  }

  const { data: linked, error: linkError } = await supabaseAdmin
    .from('games')
    .update({ rematch_game_id: newGameId, rematch_offered_by: null })
    .eq('id', game.id)
    .eq('rematch_offered_by', offererId)
    .is('rematch_game_id', null)
    .select('id');

  if (linkError || !Array.isArray(linked) || linked.length === 0) {
    if (linkError) log.error('Failed to link rematch game', { err: linkError, ...gameLogContext(game) });
    const { error: cleanupError } = await supabaseAdmin.from('games').delete().eq('id', newGameId);
    if (cleanupError) {
      log.error('Failed to delete orphaned rematch game', { err: cleanupError, newGameId, ...gameLogContext(game) });
    }
    return { ok: false, reason: linkError ? 'error' : 'offer-gone' };
  }

  return { ok: true, gameId: newGameId };
}
