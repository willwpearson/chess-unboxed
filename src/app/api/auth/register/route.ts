import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { rateLimit, getClientIp } from '@/lib/rateLimit';
import { createLogger } from '@/lib/logger';
import { passwordSchema, PASSWORD_HASH_ROUNDS } from '@/lib/passwordPolicy';
import { isEmailOrUsernameTaken } from '@/lib/server/userLookup';
import { sendVerificationLink } from '@/lib/server/emailVerification';

const log = createLogger('api/auth/register');

const registerSchema = z.object({
  email: z.string().email('Invalid email address'),
  username: z.string().min(3, 'Username must be at least 3 characters').max(20, 'Username must be at most 20 characters'),
  password: passwordSchema,
  displayName: z.string().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    const { allowed, retryAfterSeconds } = rateLimit(`register:${ip}`, 3, 60 * 60 * 1000);
    if (!allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many registration attempts. Please try again later.' },
        { status: 429, headers: retryAfterSeconds ? { 'Retry-After': String(retryAfterSeconds) } : undefined }
      );
    }

    const body = await request.json();
    const validatedData = registerSchema.parse(body);

    const { email, username, password, displayName } = validatedData;

    // Check if user already exists
    if (await isEmailOrUsernameTaken(email, username)) {
      return NextResponse.json(
        { success: false, error: 'User with this email or username already exists' },
        { status: 400 }
      );
    }

    // Hash password
    const passwordHash = await bcrypt.hash(password, PASSWORD_HASH_ROUNDS);

    // Create user
    const { data: user, error } = await supabaseAdmin
      .from('users')
      .insert({
        email,
        username,
        display_name: displayName || username,
        password_hash: passwordHash,
        is_active: true,
        current_rating: 1200,
        peak_rating: 1200,
      })
      .select()
      .single();

    if (error) {
      log.error('Error creating user', { err: error });
      return NextResponse.json(
        { success: false, error: 'Failed to create user' },
        { status: 500 }
      );
    }

    // Best-effort: a delivery failure shouldn't fail signup, and the user can
    // ask for a new link from the verify-email banner.
    await sendVerificationLink({ id: user.id, email: user.email });

    // Remove password hash from response
    const { password_hash, ...userWithoutPassword } = user;

    return NextResponse.json({
      success: true,
      data: { user: userWithoutPassword },
      timestamp: Date.now(),
    });

  } catch (error) {
    log.error('Registration error', { err: error });
    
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