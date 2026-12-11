import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { supabaseAdmin } from '@/lib/supabase';
import { getAuthUserId } from '@/lib/server/authUser';
import { rateLimit } from '@/lib/rateLimit';
import { anonymiseAccount } from '@/lib/server/accountDeletion';
import { createLogger } from '@/lib/logger';

const log = createLogger('api/users/delete-account');

const deleteAccountSchema = z.object({
  password: z.string().min(1, 'Password is required for account deletion').max(200),
  confirmText: z.literal('DELETE', { errorMap: () => ({ message: 'Please type DELETE to confirm account deletion' }) }),
});

// Per user, like change-password: stops a stolen session brute-forcing the
// password through this route.
const RATE_LIMIT_ATTEMPTS = 5;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

/**
 * DELETE /api/users/delete-account { password, confirmText: 'DELETE' }
 * Deletes the signed-in account after re-checking the password. The account
 * is anonymised rather than removed (see src/lib/server/accountDeletion.ts):
 * games in progress are forfeited, personal data is wiped, and opponents
 * keep their history with a "Deleted player".
 */
export async function DELETE(request: NextRequest) {
  const userId = await getAuthUserId(request);
  if (!userId) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const { allowed, retryAfterSeconds } = rateLimit(`delete-account:${userId}`, RATE_LIMIT_ATTEMPTS, RATE_LIMIT_WINDOW_MS);
  if (!allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many attempts. Please try again later.' },
      { status: 429, headers: retryAfterSeconds ? { 'Retry-After': String(retryAfterSeconds) } : undefined }
    );
  }

  let body: z.infer<typeof deleteAccountSchema>;
  try {
    body = deleteAccountSchema.parse(await request.json());
  } catch (err) {
    const message = err instanceof z.ZodError ? err.errors[0].message : 'Invalid request body';
    return NextResponse.json({ success: false, error: message }, { status: 400 });
  }

  try {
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
        { success: false, error: 'Guest accounts have no password to confirm deletion with' },
        { status: 400 }
      );
    }
    if (!(await bcrypt.compare(body.password, user.password_hash))) {
      return NextResponse.json({ success: false, error: 'Incorrect password' }, { status: 400 });
    }

    await anonymiseAccount(userId);
    log.info('Account deleted', { userId });

    const response = NextResponse.json({ success: true, message: 'Account deleted successfully', timestamp: Date.now() });
    response.cookies.set('auth-token', '', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 0,
      path: '/',
    });
    return response;
  } catch (err) {
    log.error('Account deletion failed', { err, userId });
    return NextResponse.json(
      { success: false, error: 'Failed to delete account. Please try again.' },
      { status: 500 }
    );
  }
}
