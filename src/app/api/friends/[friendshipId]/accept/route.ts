import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getAuthUserId } from '@/lib/server/authUser';
import { rateLimit } from '@/lib/rateLimit';
import { createLogger } from '@/lib/logger';
import { friendshipIdSchema, loadOwnFriendship } from '@/lib/server/friends';

const log = createLogger('api/friends/[friendshipId]/accept');

/** POST /api/friends/[friendshipId]/accept: accept a request sent to you. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ friendshipId: string }> }) {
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
    // Only the person who was asked can accept.
    if (!row || row.addressee_id !== userId) {
      return NextResponse.json({ success: false, error: 'Friend request not found' }, { status: 404 });
    }
    if (row.status === 'accepted') {
      return NextResponse.json({ success: true, data: { friendshipId: row.id, status: 'accepted' } });
    }

    const { data: updated, error } = await supabaseAdmin
      .from('friendships')
      .update({ status: 'accepted', accepted_at: new Date().toISOString() })
      .eq('id', row.id)
      .eq('status', 'pending')
      .select('id');
    if (error) throw error;
    if (!updated || updated.length === 0) {
      // Withdrawn between our read and the update.
      return NextResponse.json({ success: false, error: 'Friend request not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, data: { friendshipId: row.id, status: 'accepted' } });
  } catch (err) {
    log.error('Failed to accept friend request', { err, userId, friendshipId });
    return NextResponse.json({ success: false, error: 'Failed to accept friend request' }, { status: 500 });
  }
}
