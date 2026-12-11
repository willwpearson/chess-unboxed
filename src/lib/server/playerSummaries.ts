import { supabaseAdmin } from '@/lib/supabase';
import type { PlayerSummary } from '@/lib/gameHistory';

/**
 * Public name details for a set of user ids, keyed by id. Ids with no
 * matching user are simply absent. Throws on a database error.
 */
export async function fetchPlayerSummaries(ids: Array<string | null | undefined>): Promise<Record<string, PlayerSummary>> {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (unique.length === 0) return {};

  const { data, error } = await supabaseAdmin.from('users').select('id, username, display_name').in('id', unique);
  if (error) throw new Error(`Failed to load player names: ${error.message}`);

  const byId: Record<string, PlayerSummary> = {};
  for (const row of (data ?? []) as Array<{ id: string; username: string; display_name: string | null }>) {
    byId[row.id] = { id: row.id, username: row.username, display_name: row.display_name || row.username };
  }
  return byId;
}
