import { supabaseAdmin } from '@/lib/supabase';
import { sendVerificationEmail } from '@/lib/email';
import { createLogger } from '@/lib/logger';
import { appUrl, createAuthToken, hashAuthToken, isAuthTokenRedeemable } from '@/lib/server/authTokens';

const log = createLogger('server/emailVerification');

export const VERIFICATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Issues a fresh verification token for `user` and emails the link. Returns
 * false (after logging) instead of throwing, so callers like registration can
 * treat delivery as best-effort; the user can always ask for a new link.
 */
export async function sendVerificationLink(user: { id: string; email: string }): Promise<boolean> {
  const { rawToken, tokenHash } = createAuthToken();

  const { error } = await supabaseAdmin.from('email_verification_tokens').insert({
    user_id: user.id,
    token_hash: tokenHash,
    expires_at: new Date(Date.now() + VERIFICATION_TOKEN_TTL_MS).toISOString(),
  });
  if (error) {
    log.error('Failed to store verification token', { err: error, userId: user.id });
    return false;
  }

  try {
    await sendVerificationEmail(user.email, `${appUrl()}/verify-email?token=${rawToken}`);
    return true;
  } catch (err) {
    log.error('Failed to send verification email', { err, userId: user.id });
    return false;
  }
}

export type RedeemResult = { ok: true; userId: string } | { ok: false; reason: 'invalid' | 'error' };

/**
 * Marks the account behind `rawToken` as verified. The token is claimed with
 * a conditional update (used_at still null), so it works exactly once even
 * if the link is opened twice at the same moment.
 */
export async function redeemVerificationToken(rawToken: string): Promise<RedeemResult> {
  const { data: token, error: tokenError } = await supabaseAdmin
    .from('email_verification_tokens')
    .select('id, user_id, used_at, expires_at')
    .eq('token_hash', hashAuthToken(rawToken))
    .single();

  if (tokenError || !token || !isAuthTokenRedeemable(token)) {
    return { ok: false, reason: 'invalid' };
  }

  const { data: claimed, error: claimError } = await supabaseAdmin
    .from('email_verification_tokens')
    .update({ used_at: new Date().toISOString() })
    .eq('id', token.id)
    .is('used_at', null)
    .select('id');
  if (claimError) {
    log.error('Failed to claim verification token', { err: claimError, userId: token.user_id });
    return { ok: false, reason: 'error' };
  }
  if (!claimed || claimed.length === 0) return { ok: false, reason: 'invalid' };

  const { error: userError } = await supabaseAdmin
    .from('users')
    .update({ is_verified: true })
    .eq('id', token.user_id)
    .eq('is_active', true);
  if (userError) {
    log.error('Failed to mark user verified', { err: userError, userId: token.user_id });
    return { ok: false, reason: 'error' };
  }

  return { ok: true, userId: token.user_id };
}
