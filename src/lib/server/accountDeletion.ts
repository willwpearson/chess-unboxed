import { supabaseAdmin } from '@/lib/supabase';
import { applyRankedResult } from '@/lib/server/applyGameResult';
import { createLogger } from '@/lib/logger';
import { gameLogContext } from '@/lib/server/gameLogContext';

const log = createLogger('lib/server/accountDeletion');

/**
 * Deleting an account anonymises the user rather than removing the row
 * (decided 2026-12-11): games reference players with no ON DELETE rule, and
 * opponents should keep their history and replays. Everything personal is
 * wiped or deleted, the username is freed, and the row can never sign in
 * again. Every step can safely run twice, so a failed deletion can just be
 * retried.
 */

export const DELETED_DISPLAY_NAME = 'Deleted player';

/** A unique placeholder that frees the user's real username for reuse. */
export function deletedUsername(userId: string): string {
  return `deleted_${userId.replace(/-/g, '').slice(0, 12)}`;
}

/** The users-row update that strips everything personal. */
export function anonymisedUserFields(userId: string, now = new Date()) {
  return {
    email: null,
    username: deletedUsername(userId),
    display_name: DELETED_DISPLAY_NAME,
    bio: null,
    avatar_url: null,
    country: null,
    timezone: null,
    birth_date: null,
    fide_rating: null,
    preferred_time_control: null,
    playstyle_tags: null,
    password_hash: null,
    is_verified: false,
    is_active: false,
    profile_visibility: 'private',
    allow_friend_requests: false,
    show_online_status: false,
    updated_at: now.toISOString(),
  };
}

async function check<T extends { error: unknown }>(step: string, result: PromiseLike<T> | T): Promise<T> {
  const settled = await result;
  if (settled.error) throw Object.assign(new Error(`Account deletion failed at: ${step}`), { cause: settled.error });
  return settled;
}

/** Resigns every game the user is still playing, so opponents get the win (and rating) now. */
async function forfeitActiveGames(userId: string): Promise<void> {
  for (const seat of ['white_player_id', 'black_player_id'] as const) {
    const { data: games } = await check(
      `load active games (${seat})`,
      supabaseAdmin.from('games').select('*').eq(seat, userId).eq('status', 'in_progress')
    );
    for (const game of games ?? []) {
      const winnerId = seat === 'white_player_id' ? game.black_player_id : game.white_player_id;
      // Guarded on status so a game that ended in the meantime is left alone.
      const { data: updated } = await check(
        'forfeit game',
        supabaseAdmin
          .from('games')
          .update({ status: 'completed', winner_id: winnerId, ended_at: new Date().toISOString() })
          .eq('id', game.id)
          .eq('status', 'in_progress')
          .select('id')
      );
      if (updated?.length) {
        log.info('Forfeited game for account deletion', gameLogContext(game));
        await applyRankedResult(game, winnerId);
      }
    }
  }
}

/** Removes uploaded avatars (`<userId>_<timestamp>.<ext>`). Best effort: a leftover file isn't worth failing over. */
async function removeAvatars(userId: string): Promise<void> {
  try {
    const bucket = supabaseAdmin.storage?.from('avatars');
    if (!bucket) return;
    const { data: files, error } = await bucket.list('', { search: userId, limit: 100 });
    if (error) throw error;
    const names = (files ?? []).map((f: { name: string }) => f.name).filter((name: string) => name.startsWith(`${userId}_`));
    if (names.length) {
      const { error: removeError } = await bucket.remove(names);
      if (removeError) throw removeError;
    }
  } catch (err) {
    log.warn('Failed to remove avatar files', { err, userId });
  }
}

export async function anonymiseAccount(userId: string): Promise<void> {
  await forfeitActiveGames(userId);

  // Stop anything that could start a new game.
  await check(
    'cancel queue entries',
    supabaseAdmin
      .from('matchmaking_queue')
      .update({ status: 'cancelled', cancelled_at: new Date().toISOString() })
      .eq('user_id', userId)
      .eq('status', 'waiting')
  );
  await check(
    'cancel lobbies',
    supabaseAdmin
      .from('lobbies')
      .update({ status: 'cancelled', cancelled_at: new Date().toISOString() })
      .eq('host_id', userId)
      .eq('status', 'waiting')
  );

  await check(
    'decline challenges',
    supabaseAdmin
      .from('lobbies')
      .update({ status: 'declined', cancelled_at: new Date().toISOString() })
      .eq('invited_user_id', userId)
      .eq('status', 'waiting')
  );

  // Personal data that isn't needed for anyone else's history.
  for (const [table, column] of [
    ['user_sessions', 'user_id'],
    ['password_reset_tokens', 'user_id'],
    ['email_verification_tokens', 'user_id'],
    ['friendships', 'requester_id'],
    ['friendships', 'addressee_id'],
    ['game_messages', 'sender_id'],
    ['user_ratings', 'user_id'],
    ['user_puzzle_ratings', 'user_id'],
    ['puzzle_attempts', 'user_id'],
  ] as const) {
    await check(`delete ${table}.${column}`, supabaseAdmin.from(table).delete().eq(column, userId));
  }

  await removeAvatars(userId);

  // Last, so a failure above leaves an account that can sign in and retry.
  await check('anonymise user', supabaseAdmin.from('users').update(anonymisedUserFields(userId)).eq('id', userId));
}
