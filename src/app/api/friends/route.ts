import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase';
import { getAuthUserId } from '@/lib/server/authUser';
import { rateLimit } from '@/lib/rateLimit';
import { createLogger } from '@/lib/logger';
import { touchLastSeen } from '@/lib/server/lastSeen';
import { findFriendship, listFriendships, otherUserId } from '@/lib/server/friends';
import {
  presenceOf,
  sortFriends,
  type ChallengeEntry,
  type FriendEntry,
  type FriendRequestEntry,
  type FriendsData,
  type FriendUser,
} from '@/lib/friends';

const log = createLogger('api/friends');

interface ChallengeLobbyRow {
  id: string;
  invite_code: string;
  host_id: string;
  initial_time_sec: number | null;
  increment_sec: number | null;
  expires_at: string;
}

interface UserRow extends FriendUser {
  last_seen: string | null;
  show_online_status: boolean | null;
}

function toFriendUser(row: UserRow): FriendUser {
  return {
    id: row.id,
    username: row.username,
    display_name: row.display_name || row.username,
    avatar_url: row.avatar_url ?? null,
    current_rating: row.current_rating ?? 1200,
  };
}

/**
 * GET /api/friends: the caller's friends with online status, pending
 * requests both ways, and open challenges from friends. Polled by the
 * friends page, so it also refreshes the caller's own last_seen (no
 * Realtime presence; see docs/MULTIPLAYER_PROGRESS.md).
 */
export async function GET(request: NextRequest) {
  const userId = await getAuthUserId(request);
  if (!userId) {
    return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
  }

  try {
    await touchLastSeen(userId);

    const friendships = await listFriendships(userId);

    const { data: lobbyRows, error: lobbyError } = await supabaseAdmin
      .from('lobbies')
      .select('id, invite_code, host_id, initial_time_sec, increment_sec, expires_at')
      .eq('invited_user_id', userId)
      .eq('status', 'waiting');
    if (lobbyError) throw lobbyError;
    const now = Date.now();
    const openChallenges = ((lobbyRows ?? []) as ChallengeLobbyRow[]).filter(
      (l) => new Date(l.expires_at).getTime() > now
    );

    const ids = [...new Set([...friendships.map((f) => otherUserId(f, userId)), ...openChallenges.map((l) => l.host_id)])];
    const users: Record<string, UserRow> = {};
    if (ids.length > 0) {
      const { data, error } = await supabaseAdmin
        .from('users')
        .select('id, username, display_name, avatar_url, current_rating, last_seen, show_online_status')
        .in('id', ids)
        .eq('is_active', true);
      if (error) throw error;
      for (const row of (data ?? []) as UserRow[]) users[row.id] = row;
    }

    const accepted = friendships.filter((f) => f.status === 'accepted' && users[otherUserId(f, userId)]);
    const friendIds = accepted.map((f) => otherUserId(f, userId));

    // Who is mid-game: one query per colour, so no ids go into an .or() string.
    const playing = new Set<string>();
    if (friendIds.length > 0) {
      for (const column of ['white_player_id', 'black_player_id'] as const) {
        const { data, error } = await supabaseAdmin
          .from('games')
          .select(column)
          .eq('status', 'in_progress')
          .in(column, friendIds);
        if (error) throw error;
        for (const row of (data ?? []) as Array<Record<string, string>>) playing.add(row[column]);
      }
    }

    const friends: FriendEntry[] = accepted.map((f) => {
      const row = users[otherUserId(f, userId)];
      return {
        friendshipId: f.id,
        user: toFriendUser(row),
        presence: presenceOf(
          { lastSeen: row.last_seen, showOnlineStatus: row.show_online_status !== false, inGame: playing.has(row.id) },
          now
        ),
      };
    });

    const requests = (direction: 'incoming' | 'outgoing'): FriendRequestEntry[] =>
      friendships
        .filter((f) => f.status === 'pending' && (direction === 'incoming' ? f.addressee_id : f.requester_id) === userId)
        .filter((f) => users[otherUserId(f, userId)])
        .map((f) => ({ friendshipId: f.id, user: toFriendUser(users[otherUserId(f, userId)]), created_at: f.created_at }));

    const challenges: ChallengeEntry[] = openChallenges
      .filter((l) => users[l.host_id])
      .map((l) => ({
        lobbyId: l.id,
        inviteCode: l.invite_code,
        from: toFriendUser(users[l.host_id]),
        initial_time_sec: l.initial_time_sec ?? null,
        increment_sec: l.increment_sec ?? null,
        expires_at: l.expires_at,
      }));

    const data: FriendsData = {
      friends: sortFriends(friends),
      incoming: requests('incoming'),
      outgoing: requests('outgoing'),
      challenges,
    };
    return NextResponse.json({ success: true, data, timestamp: Date.now() });
  } catch (err) {
    log.error('Failed to load friends', { err, userId });
    return NextResponse.json({ success: false, error: 'Failed to load friends' }, { status: 500 });
  }
}

const requestSchema = z.object({
  username: z.string().trim().min(1, 'Enter a username').max(50),
});

/**
 * POST /api/friends { username }: send a friend request. If that player
 * already asked you, this accepts their request instead.
 */
export async function POST(request: NextRequest) {
  const userId = await getAuthUserId(request);
  if (!userId) {
    return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
  }

  const { allowed, retryAfterSeconds } = rateLimit(`friend-request:${userId}`, 30, 60 * 60 * 1000);
  if (!allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many friend requests. Please try again later.' },
      { status: 429, headers: retryAfterSeconds ? { 'Retry-After': String(retryAfterSeconds) } : undefined }
    );
  }

  let body: z.infer<typeof requestSchema>;
  try {
    body = requestSchema.parse(await request.json());
  } catch (err) {
    const message = err instanceof z.ZodError ? err.errors[0].message : 'Invalid request body';
    return NextResponse.json({ success: false, error: message }, { status: 400 });
  }

  try {
    const { data: me } = await supabaseAdmin.from('users').select('id, is_guest').eq('id', userId).single();
    if (!me) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }
    if (me.is_guest) {
      return NextResponse.json({ success: false, error: 'Create an account to add friends' }, { status: 403 });
    }

    const { data: target } = await supabaseAdmin
      .from('users')
      .select('id, is_guest, allow_friend_requests')
      .eq('username', body.username)
      .eq('is_active', true)
      .single();
    if (!target) {
      return NextResponse.json({ success: false, error: 'No player with that username' }, { status: 404 });
    }
    if (target.id === userId) {
      return NextResponse.json({ success: false, error: "You can't add yourself" }, { status: 400 });
    }

    const existing = await findFriendship(userId, target.id);
    if (existing?.status === 'accepted') {
      return NextResponse.json({ success: false, error: "You're already friends" }, { status: 409 });
    }
    if (existing && existing.requester_id === userId) {
      return NextResponse.json({ success: false, error: 'Friend request already sent' }, { status: 409 });
    }
    if (existing) {
      // They already asked us: treat this as accepting.
      const { error } = await supabaseAdmin
        .from('friendships')
        .update({ status: 'accepted', accepted_at: new Date().toISOString() })
        .eq('id', existing.id)
        .eq('status', 'pending');
      if (error) throw error;
      return NextResponse.json({ success: true, data: { friendshipId: existing.id, status: 'accepted' } });
    }

    if (target.is_guest || target.allow_friend_requests === false) {
      return NextResponse.json(
        { success: false, error: "This player isn't accepting friend requests" },
        { status: 403 }
      );
    }

    const { data: created, error: insertError } = await supabaseAdmin
      .from('friendships')
      .insert({ requester_id: userId, addressee_id: target.id, status: 'pending' })
      .select('id')
      .single();
    if (insertError || !created) {
      // Unique pair index: the other player sent a request at the same moment.
      if (insertError?.code === '23505') {
        return NextResponse.json({ success: false, error: 'A request between you already exists' }, { status: 409 });
      }
      throw insertError ?? new Error('Insert returned no row');
    }

    return NextResponse.json({ success: true, data: { friendshipId: created.id, status: 'pending' } });
  } catch (err) {
    log.error('Failed to send friend request', { err, userId });
    return NextResponse.json({ success: false, error: 'Failed to send friend request' }, { status: 500 });
  }
}
