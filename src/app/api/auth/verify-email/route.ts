import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { rateLimit, getClientIp } from '@/lib/rateLimit';
import { redeemVerificationToken } from '@/lib/server/emailVerification';

// Deliberately doesn't require a session: the link is often opened on a
// different device (phone mail app) from the one that signed up. Holding the
// token proves control of the inbox, which is all verification means.
const verifySchema = z.object({
  token: z.string().regex(/^[0-9a-f]{64}$/, 'Invalid verification link'),
});

const INVALID_LINK = { success: false, error: 'This verification link is invalid or has expired.' };

export async function POST(request: NextRequest) {
  const { allowed, retryAfterSeconds } = rateLimit(`verify-email:${getClientIp(request)}`, 20, 15 * 60 * 1000);
  if (!allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many requests. Please try again later.' },
      { status: 429, headers: retryAfterSeconds ? { 'Retry-After': String(retryAfterSeconds) } : undefined }
    );
  }

  const parsed = verifySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(INVALID_LINK, { status: 400 });
  }

  const result = await redeemVerificationToken(parsed.data.token);
  if (!result.ok) {
    if (result.reason === 'invalid') return NextResponse.json(INVALID_LINK, { status: 400 });
    if (result.reason === 'email-taken') {
      return NextResponse.json(
        { success: false, error: 'That email address is already used by another account.' },
        { status: 409 }
      );
    }
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }

  return NextResponse.json({
    success: true,
    data: {
      purpose: result.purpose,
      message: result.purpose === 'change_email' ? 'Your email address has been changed.' : 'Your email is verified.',
    },
    timestamp: Date.now(),
  });
}
