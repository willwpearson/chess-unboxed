import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getAuthUserId } from '@/lib/server/authUser';
import { rateLimit } from '@/lib/rateLimit';
import { createLogger } from '@/lib/logger';
import { friendshipIdSchema, loadOwnFriendship, otherUserId } from '@/lib/server/friends';

const log = createLogger('api/friends/[friendshipId]');

/**
 * DELETE /api/friends/[friendshipId]: unfriend, cancel a request you sent,
 * or decline one you received. Also withdraws any open challenges between
 * the two players, so an ex-friend can't still accept one.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ friendshipId: string }> }) {
  const { friendshipId } = await params;
  const userId = await getAuthUserId(request);
  if (!userId) {
    return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
  }
  if (!friendshipIdSchema.safeParse(friendshipId).success) {
    return NextResponse.json({ success: false, error: 'Invalid friendship id' }, { status: 400 });
  }

  const { allowed } = rateLimit(`friend-action:${userId}`, 60, 60 * 60 * 1000);
  if (!allowed) {
    return NextResponse.json({ success: false, error: 'Too many requests. Please try again later.' }, { status: 429 });
  }

  try {
    const row = await loadOwnFriendship(friendshipId, userId);
    if (!row) {
      return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }

    const { error } = await supabaseAdmin.from('friendships').delete().eq('id', row.id);
    if (error) throw error;

    const other = otherUserId(row, userId);
    for (const [host, invited] of [
      [userId, other],
      [other, userId],
    ]) {
      const { error: lobbyError } = await supabaseAdmin
        .from('lobbies')
        .update({ status: 'cancelled', cancelled_at: new Date().toISOString() })
        .eq('host_id', host)
        .eq('invited_user_id', invited)
        .eq('status', 'waiting');
      if (lobbyError) log.warn('Failed to withdraw challenges after unfriending', { err: lobbyError, userId });
    }

    return NextResponse.json({ success: true, data: { friendshipId: row.id } });
  } catch (err) {
    log.error('Failed to remove friendship', { err, userId, friendshipId });
    return NextResponse.json({ success: false, error: 'Failed to update friends' }, { status: 500 });
  }
}
