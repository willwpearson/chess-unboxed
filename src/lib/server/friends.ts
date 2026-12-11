import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase';

export interface FriendshipRow {
  id: string;
  created_at: string;
  requester_id: string;
  addressee_id: string;
  status: 'pending' | 'accepted';
  accepted_at: string | null;
}

const FRIENDSHIP_COLUMNS = 'id, created_at, requester_id, addressee_id, status, accepted_at';

export class FriendsQueryError extends Error {}

// Each direction is its own .eq() query rather than one .or(and(...)) so no
// id is ever interpolated into a PostgREST filter string.

/** Every friendship row (pending or accepted) the user is part of. */
export async function listFriendships(userId: string): Promise<FriendshipRow[]> {
  const rows: FriendshipRow[] = [];
  for (const column of ['requester_id', 'addressee_id'] as const) {
    const { data, error } = await supabaseAdmin.from('friendships').select(FRIENDSHIP_COLUMNS).eq(column, userId);
    if (error) throw new FriendsQueryError(`friendships by ${column}: ${error.message}`);
    rows.push(...((data ?? []) as FriendshipRow[]));
  }
  return rows;
}

/** The friendship row between two users, in either direction, if any. */
export async function findFriendship(a: string, b: string): Promise<FriendshipRow | null> {
  for (const [requester, addressee] of [
    [a, b],
    [b, a],
  ]) {
    const { data, error } = await supabaseAdmin
      .from('friendships')
      .select(FRIENDSHIP_COLUMNS)
      .eq('requester_id', requester)
      .eq('addressee_id', addressee)
      .limit(1);
    if (error) throw new FriendsQueryError(`friendship lookup: ${error.message}`);
    if (Array.isArray(data) && data.length > 0) return data[0] as FriendshipRow;
  }
  return null;
}

export async function areFriends(a: string, b: string): Promise<boolean> {
  return (await findFriendship(a, b))?.status === 'accepted';
}

/** The other user in a friendship row. */
export function otherUserId(row: Pick<FriendshipRow, 'requester_id' | 'addressee_id'>, userId: string): string {
  return row.requester_id === userId ? row.addressee_id : row.requester_id;
}

export const friendshipIdSchema = z.string().uuid();

/**
 * A friendship row the user is part of. A row that belongs to other people
 * reads as missing, so ids can't be probed.
 */
export async function loadOwnFriendship(friendshipId: string, userId: string): Promise<FriendshipRow | null> {
  const { data } = await supabaseAdmin.from('friendships').select(FRIENDSHIP_COLUMNS).eq('id', friendshipId).single();
  const row = data as FriendshipRow | null;
  if (!row || (row.requester_id !== userId && row.addressee_id !== userId)) return null;
  return row;
}
