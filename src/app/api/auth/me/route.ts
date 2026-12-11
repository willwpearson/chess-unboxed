import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getAuthSession } from '@/lib/server/authUser';
import { sweepAbandonedGamesForUser, sweepGloballyAbandonedGames } from '@/lib/server/abandonment';
import { createLogger } from '@/lib/logger';

const log = createLogger('api/auth/me');

export async function GET(request: NextRequest) {
  try {
    // A valid signature isn't enough: the session the token names must still
    // be active (not logged out, revoked or expired).
    const session = await getAuthSession(request);
    if (!session) {
      return NextResponse.json(
        { success: false, error: 'Invalid or expired session' },
        { status: 401 }
      );
    }

    // Get user from database
    const { data: user, error } = await supabaseAdmin
      .from('users')
      .select('*')
      .eq('id', session.userId)
      .single();

    if (error || !user) {
      return NextResponse.json(
        { success: false, error: 'User not found' },
        { status: 404 }
      );
    }

    // Check if user is still active
    if (!user.is_active) {
      return NextResponse.json(
        { success: false, error: 'Account is deactivated' },
        { status: 401 }
      );
    }

    // Update last seen
    await supabaseAdmin
      .from('users')
      .update({ last_seen: new Date().toISOString() })
      .eq('id', user.id);

    // Best-effort: sweep any of this user's own in_progress games where the
    // opponent has gone stale. Closes most of the "both players abandoned
    // simultaneously" gap (see src/lib/server/abandonment.ts) — never lets a
    // sweep failure break the /me response itself.
    try {
      await sweepAbandonedGamesForUser(user.id);
    } catch (sweepError) {
      log.error('Abandonment sweep error', { err: sweepError });
    }

    // Best-effort: also reap a small batch of games where BOTH players went
    // stale simultaneously (no surviving participant to trigger the sweep
    // above for that specific game). Runs on behalf of ANY authenticated
    // user, not just the two players involved — see
    // src/lib/server/abandonment.ts's sweepGloballyAbandonedGames.
    try {
      await sweepGloballyAbandonedGames();
    } catch (globalSweepError) {
      log.error('Global abandonment sweep error', { err: globalSweepError });
    }

    // Remove sensitive data from response
    const { password_hash, ...userWithoutPassword } = user;

    return NextResponse.json({
      success: true,
      data: { 
        user: userWithoutPassword,
        isGuest: user.is_guest === true,
      },
      timestamp: Date.now(),
    });

  } catch (error) {
    log.error('Auth me error', { err: error });
    
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}