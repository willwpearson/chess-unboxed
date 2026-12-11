import { supabaseAdmin } from '@/lib/supabase';
import { sendEmailChangeConfirmation, sendEmailChangedNotice, sendVerificationEmail } from '@/lib/email';
import { createLogger } from '@/lib/logger';
import { appUrl, createAuthToken, hashAuthToken, isAuthTokenRedeemable } from '@/lib/server/authTokens';
import { isEmailTaken } from '@/lib/server/userLookup';

const log = createLogger('server/emailVerification');

export const VERIFICATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

export type EmailTokenPurpose = 'verify' | 'change_email';

/**
 * Stores a token vouching for `email` on behalf of `userId` and returns the
 * raw token for the link, or null (after logging) if it couldn't be stored.
 */
async function issueEmailToken(userId: string, email: string, purpose: EmailTokenPurpose): Promise<string | null> {
  const { rawToken, tokenHash } = createAuthToken();
  const { error } = await supabaseAdmin.from('email_verification_tokens').insert({
    user_id: userId,
    token_hash: tokenHash,
    purpose,
    email,
    expires_at: new Date(Date.now() + VERIFICATION_TOKEN_TTL_MS).toISOString(),
  });
  if (error) {
    log.error('Failed to store email token', { err: error, userId, purpose });
    return null;
  }
  return rawToken;
}

const verifyUrl = (rawToken: string) => `${appUrl()}/verify-email?token=${rawToken}`;

/**
 * Issues a fresh verification token for `user` and emails the link. Returns
 * false (after logging) instead of throwing, so callers like registration can
 * treat delivery as best-effort; the user can always ask for a new link.
 */
export async function sendVerificationLink(user: { id: string; email: string }): Promise<boolean> {
  const rawToken = await issueEmailToken(user.id, user.email, 'verify');
  if (!rawToken) return false;
  try {
    await sendVerificationEmail(user.email, verifyUrl(rawToken));
    return true;
  } catch (err) {
    log.error('Failed to send verification email', { err, userId: user.id });
    return false;
  }
}

/**
 * Emails `newEmail` a link that, once opened, makes it the account's email.
 * Nothing about the account changes until then.
 */
export async function sendEmailChangeLink(userId: string, newEmail: string): Promise<boolean> {
  const rawToken = await issueEmailToken(userId, newEmail, 'change_email');
  if (!rawToken) return false;
  try {
    await sendEmailChangeConfirmation(newEmail, verifyUrl(rawToken));
    return true;
  } catch (err) {
    log.error('Failed to send email change confirmation', { err, userId });
    return false;
  }
}

export type RedeemResult =
  | { ok: true; userId: string; purpose: EmailTokenPurpose }
  | { ok: false; reason: 'invalid' | 'email-taken' | 'error' };

/**
 * Redeems an emailed link. The token is claimed with a conditional update
 * (used_at still null), so it works exactly once even if the link is opened
 * twice at the same moment.
 *
 * - 'verify' marks the account verified, but only while its email is still
 *   the address the link went to: a link for an old address can't vouch for
 *   a newer one.
 * - 'change_email' swaps the new address in (already verified, since this
 *   link proves the inbox), cancels every other outstanding link, and tells
 *   the old address.
 */
export async function redeemVerificationToken(rawToken: string): Promise<RedeemResult> {
  const { data: token, error: tokenError } = await supabaseAdmin
    .from('email_verification_tokens')
    .select('id, user_id, used_at, expires_at, purpose, email')
    .eq('token_hash', hashAuthToken(rawToken))
    .single();

  if (tokenError || !token || !token.email || !isAuthTokenRedeemable(token)) {
    return { ok: false, reason: 'invalid' };
  }
  const purpose: EmailTokenPurpose = token.purpose === 'change_email' ? 'change_email' : 'verify';

  let oldEmail: string | null = null;
  if (purpose === 'change_email') {
    const { data: user, error: userError } = await supabaseAdmin
      .from('users')
      .select('id, email, is_active')
      .eq('id', token.user_id)
      .single();
    if (userError || !user || !user.is_active) return { ok: false, reason: 'invalid' };
    oldEmail = user.email;
    try {
      if (await isEmailTaken(token.email, token.user_id)) return { ok: false, reason: 'email-taken' };
    } catch (err) {
      log.error('Email availability check failed', { err, userId: token.user_id });
      return { ok: false, reason: 'error' };
    }
  }

  const { data: claimed, error: claimError } = await supabaseAdmin
    .from('email_verification_tokens')
    .update({ used_at: new Date().toISOString() })
    .eq('id', token.id)
    .is('used_at', null)
    .select('id');
  if (claimError) {
    log.error('Failed to claim email token', { err: claimError, userId: token.user_id });
    return { ok: false, reason: 'error' };
  }
  if (!claimed || claimed.length === 0) return { ok: false, reason: 'invalid' };

  if (purpose === 'verify') {
    const { data: verified, error: userError } = await supabaseAdmin
      .from('users')
      .update({ is_verified: true })
      .eq('id', token.user_id)
      .eq('email', token.email)
      .eq('is_active', true)
      .select('id');
    if (userError) {
      log.error('Failed to mark user verified', { err: userError, userId: token.user_id });
      return { ok: false, reason: 'error' };
    }
    if (!verified || verified.length === 0) return { ok: false, reason: 'invalid' };
    return { ok: true, userId: token.user_id, purpose };
  }

  const { error: swapError } = await supabaseAdmin
    .from('users')
    .update({ email: token.email, is_verified: true, updated_at: new Date().toISOString() })
    .eq('id', token.user_id)
    .eq('is_active', true);
  if (swapError) {
    log.error('Failed to change email', { err: swapError, userId: token.user_id });
    return { ok: false, reason: 'error' };
  }

  // Any other pending link (older change requests, or a verify link for the
  // old address) is now stale.
  const { error: cancelError } = await supabaseAdmin
    .from('email_verification_tokens')
    .update({ used_at: new Date().toISOString() })
    .eq('user_id', token.user_id)
    .is('used_at', null);
  if (cancelError) log.warn('Failed to cancel stale email tokens', { err: cancelError, userId: token.user_id });

  if (oldEmail && oldEmail !== token.email) {
    try {
      await sendEmailChangedNotice(oldEmail, token.email, `${appUrl()}/forgot-password`);
    } catch (err) {
      log.error('Failed to send email-changed notice', { err, userId: token.user_id });
    }
  }

  return { ok: true, userId: token.user_id, purpose };
}
