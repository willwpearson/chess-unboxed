import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { getAuthSession } from '@/lib/server/authUser';
import { revokeUserSessions } from '@/lib/server/sessions';
import { rateLimit } from '@/lib/rateLimit';
import { passwordSchema, PASSWORD_HASH_ROUNDS } from '@/lib/passwordPolicy';
import { createLogger } from '@/lib/logger';

const log = createLogger('api/users/change-password');

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: passwordSchema,
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: 'New password must be different from your current password',
    path: ['newPassword'],
  });

// Keyed per user, not per IP: the caller is authenticated, and this is what
// stops a stolen cookie being used to brute-force the current password.
const RATE_LIMIT_ATTEMPTS = 5;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

/**
 * POST /api/users/change-password
 * Change the signed-in user's password after re-checking the current one.
 */
export async function POST(request: NextRequest) {
  const session = await getAuthSession(request);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  const { userId, sessionId } = session;

  try {
    const { allowed, retryAfterSeconds } = rateLimit(
      `change-password:${userId}`,
      RATE_LIMIT_ATTEMPTS,
      RATE_LIMIT_WINDOW_MS
    );
    if (!allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many attempts. Please try again later.' },
        { status: 429, headers: retryAfterSeconds ? { 'Retry-After': String(retryAfterSeconds) } : undefined }
      );
    }

    const { currentPassword, newPassword } = changePasswordSchema.parse(await request.json());

    const { data: user, error: fetchError } = await supabaseAdmin
      .from('users')
      .select('id, password_hash, is_active, is_guest')
      .eq('id', userId)
      .single();

    if (fetchError || !user || !user.is_active) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    if (user.is_guest || !user.password_hash) {
      return NextResponse.json(
        { success: false, error: 'Guest accounts do not have a password' },
        { status: 400 }
      );
    }

    const isCurrentPasswordValid = await bcrypt.compare(currentPassword, user.password_hash);
    if (!isCurrentPasswordValid) {
      return NextResponse.json(
        { success: false, error: 'Current password is incorrect' },
        { status: 400 }
      );
    }

    const newPasswordHash = await bcrypt.hash(newPassword, PASSWORD_HASH_ROUNDS);

    const { error: updateError } = await supabaseAdmin
      .from('users')
      .update({ password_hash: newPasswordHash, updated_at: new Date().toISOString() })
      .eq('id', userId);

    if (updateError) {
      log.error('Failed to update password', { err: updateError, userId });
      return NextResponse.json(
        { success: false, error: 'Failed to update password' },
        { status: 500 }
      );
    }

    // Sign out every other device; this one stays signed in. The password
    // has already changed, so a failure here is logged rather than undone.
    try {
      await revokeUserSessions(userId, { except: sessionId });
    } catch (err) {
      log.error('Failed to revoke other sessions after password change', { err, userId });
    }

    return NextResponse.json({
      success: true,
      message: 'Password updated successfully',
      timestamp: Date.now(),
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ success: false, error: error.errors[0].message }, { status: 400 });
    }
    if (error instanceof SyntaxError) {
      return NextResponse.json({ success: false, error: 'Invalid request body' }, { status: 400 });
    }

    log.error('Password change error', { err: error, userId });
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
