import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { signAuthToken, SESSION_TTL_MS } from '@/lib/jwt';
import { createSession } from '@/lib/server/sessions';
import { rateLimit, getClientIp } from '@/lib/rateLimit';
import { createLogger } from '@/lib/logger';
import { findUserByLoginIdentifier } from '@/lib/server/userLookup';

const log = createLogger('api/auth/login');

const loginSchema = z.object({
  identifier: z.string().min(1, 'Email or username is required'),
  password: z.string().min(1, 'Password is required'),
});

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    const { allowed, retryAfterSeconds } = rateLimit(`login:${ip}`, 5, 15 * 60 * 1000);
    if (!allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many login attempts. Please try again later.' },
        { status: 429, headers: retryAfterSeconds ? { 'Retry-After': String(retryAfterSeconds) } : undefined }
      );
    }

    const body = await request.json();
    const validatedData = loginSchema.parse(body);

    const { identifier, password } = validatedData;

    // Find user by email or username
    const user = await findUserByLoginIdentifier(identifier);

    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Invalid credentials' },
        { status: 401 }
      );
    }

    // Check if user is active
    if (!user.is_active) {
      return NextResponse.json(
        { success: false, error: 'Account is deactivated' },
        { status: 401 }
      );
    }

    // Verify password
    const isPasswordValid = await bcrypt.compare(password, user.password_hash);
    if (!isPasswordValid) {
      return NextResponse.json(
        { success: false, error: 'Invalid credentials' },
        { status: 401 }
      );
    }

    // Update last seen
    await supabaseAdmin
      .from('users')
      .update({ last_seen: new Date().toISOString() })
      .eq('id', user.id);

    // The session comes first: the token names it, and every request checks it.
    const sessionId = await createSession(user.id, request);
    const token = signAuthToken({
      userId: user.id,
      sessionId,
      username: user.username,
      email: user.email,
    });

    // Remove sensitive data from response
    const { password_hash, ...userWithoutPassword } = user;

    const response = NextResponse.json({
      success: true,
      data: { 
        user: userWithoutPassword,
        token 
      },
      timestamp: Date.now(),
    });

    // Set HTTP-only cookie
    response.cookies.set('auth-token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: SESSION_TTL_MS / 1000,
      path: '/',
    });

    return response;

  } catch (error) {
    log.error('Login error', { err: error });
    
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { success: false, error: error.errors[0].message },
        { status: 400 }
      );
    }

    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}