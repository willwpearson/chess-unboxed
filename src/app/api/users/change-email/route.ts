import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase';
import { getAuthUserId } from '@/lib/server/authUser';
import { rateLimit } from '@/lib/rateLimit';
import { createLogger } from '@/lib/logger';
import { isEmailTaken } from '@/lib/server/userLookup';
import { sendEmailChangeLink } from '@/lib/server/emailVerification';

const log = createLogger('api/users/change-email');

const changeEmailSchema = z.object({
  newEmail: z.string().trim().email('Invalid email address').max(254, 'Email address is too long'),
  currentPassword: z.string().min(1, 'Current password is required'),
});

// Per user, like change-password: it stops a stolen cookie brute-forcing the
// password, and caps how many confirmation emails one account can trigger.
const RATE_LIMIT_ATTEMPTS = 5;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

/**
 * POST /api/users/change-email
 * Re-checks the password, then emails a confirmation link to the new address.
 * The account's email only changes once that link is opened.
 */
export async function POST(request: NextRequest) {
  const userId = await getAuthUserId(request);
  if (!userId) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const { allowed, retryAfterSeconds } = rateLimit(`change-email:${userId}`, RATE_LIMIT_ATTEMPTS, RATE_LIMIT_WINDOW_MS);
  if (!allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many attempts. Please try again later.' },
      { status: 429, headers: retryAfterSeconds ? { 'Retry-After': String(retryAfterSeconds) } : undefined }
    );
  }

  const parsed = changeEmailSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.errors[0]?.message ?? 'Invalid request body' },
      { status: 400 }
    );
  }
  const { newEmail, currentPassword } = parsed.data;

  try {
    const { data: user, error: fetchError } = await supabaseAdmin
      .from('users')
      .select('id, email, password_hash, is_active, is_guest')
      .eq('id', userId)
      .single();
    if (fetchError || !user || !user.is_active) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    if (user.is_guest || !user.password_hash) {
      return NextResponse.json({ success: false, error: 'Guest accounts cannot set an email' }, { status: 400 });
    }

    if (!(await bcrypt.compare(currentPassword, user.password_hash))) {
      return NextResponse.json({ success: false, error: 'Current password is incorrect' }, { status: 400 });
    }

    if (user.email && user.email.toLowerCase() === newEmail.toLowerCase()) {
      return NextResponse.json({ success: false, error: 'That is already your email address' }, { status: 400 });
    }
    // Only reachable with the right password, so revealing that an address
    // is in use doesn't hand out account enumeration.
    if (await isEmailTaken(newEmail, userId)) {
      return NextResponse.json({ success: false, error: 'That email address is already in use' }, { status: 409 });
    }

    if (!(await sendEmailChangeLink(userId, newEmail))) {
      return NextResponse.json(
        { success: false, error: 'Could not send the confirmation email. Please try again later.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, data: { pendingEmail: newEmail }, timestamp: Date.now() });
  } catch (error) {
    log.error('Change email error', { err: error, userId });
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
