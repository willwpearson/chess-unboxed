import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getAuthUserId } from '@/lib/server/authUser';
import { rateLimit } from '@/lib/rateLimit';
import { createLogger } from '@/lib/logger';
import { sendVerificationLink } from '@/lib/server/emailVerification';

const log = createLogger('api/auth/resend-verification');

export async function POST(request: NextRequest) {
  const userId = await getAuthUserId(request);
  if (!userId) {
    return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
  }

  // Per account, so one user can't use this to flood their inbox (or ours).
  const { allowed, retryAfterSeconds } = rateLimit(`resend-verification:${userId}`, 3, 60 * 60 * 1000);
  if (!allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many requests. Please try again later.' },
      { status: 429, headers: retryAfterSeconds ? { 'Retry-After': String(retryAfterSeconds) } : undefined }
    );
  }

  const { data: user, error } = await supabaseAdmin
    .from('users')
    .select('id, email, is_guest, is_active, is_verified')
    .eq('id', userId)
    .single();
  if (error || !user || !user.is_active) {
    if (error) log.warn('Resend verification user lookup failed', { err: error, userId });
    return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
  }
  if (user.is_guest || !user.email) {
    return NextResponse.json({ success: false, error: 'This account has no email to verify' }, { status: 400 });
  }
  if (user.is_verified) {
    return NextResponse.json({ success: true, data: { alreadyVerified: true }, timestamp: Date.now() });
  }

  if (!(await sendVerificationLink({ id: user.id, email: user.email }))) {
    return NextResponse.json({ success: false, error: 'Could not send the email. Please try again later.' }, { status: 500 });
  }

  return NextResponse.json({ success: true, data: { alreadyVerified: false }, timestamp: Date.now() });
}
