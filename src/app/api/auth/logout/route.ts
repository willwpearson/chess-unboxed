import { NextRequest, NextResponse } from 'next/server';
import { readAuthToken } from '@/lib/server/authUser';
import { revokeSession } from '@/lib/server/sessions';
import { createLogger } from '@/lib/logger';

const log = createLogger('api/auth/logout');

export async function POST(request: NextRequest) {
  try {
    // Sign out this device only: the session the token names. Other devices
    // stay signed in. The cookie is cleared even if this fails.
    const token = readAuthToken(request);
    if (token?.sessionId) {
      try {
        await revokeSession(token.sessionId, token.userId);
      } catch (err) {
        log.error('Failed to revoke session on logout', { err, userId: token.userId });
      }
    }

    const response = NextResponse.json({
      success: true,
      data: { message: 'Logged out successfully' },
      timestamp: Date.now(),
    });

    // Clear the auth cookie
    response.cookies.set('auth-token', '', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 0,
      path: '/',
    });

    return response;

  } catch (error) {
    log.error('Logout error', { err: error });
    
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}