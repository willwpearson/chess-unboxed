import { supabaseAdmin } from '@/lib/supabase';
import { createLogger } from '@/lib/logger';

const log = createLogger('lib/server/lastSeen');

/** Writes to users.last_seen happen at most this often per user. */
export const LAST_SEEN_THROTTLE_MS = 60 * 1000;

/**
 * Marks a user as seen now, for friends' online status. Called from the
 * frequent polls (game heartbeat, friends list), so the update only matches
 * when the stored value is older than the throttle window, so most calls
 * write nothing. Never throws: presence is best-effort.
 */
export async function touchLastSeen(userId: string, now: Date = new Date()): Promise<void> {
  try {
    const { error } = await supabaseAdmin
      .from('users')
      .update({ last_seen: now.toISOString() })
      .eq('id', userId)
      .lt('last_seen', new Date(now.getTime() - LAST_SEEN_THROTTLE_MS).toISOString());
    if (error) log.warn('Failed to update last_seen', { err: error, userId });
  } catch (err) {
    log.warn('Failed to update last_seen', { err, userId });
  }
}
