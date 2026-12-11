import { createLogger } from '@/lib/logger';

const log = createLogger('lib/email');
// Thin wrapper around Resend's HTTP API (https://resend.com) — called
// directly via fetch rather than pulling in their SDK, keeping this
// dependency-free like src/lib/rateLimit.ts and trivial to mock in tests.
// Free tier (3,000 emails/month / 100/day) is enough for this app's
// password-reset volume without adopting a paid provider.

const isDevMode = process.env.NEXT_PUBLIC_DEV_MODE === 'true';

function resolveConfig(): { apiKey: string; from: string } {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (apiKey && from) return { apiKey, from };
  if (isDevMode) return { apiKey: '', from: '' };
  throw new Error(
    'RESEND_API_KEY / EMAIL_FROM environment variables are not set. Refusing to silently skip sending email.'
  );
}

interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  /** What the link is for, used in the dev-mode log line. */
  purpose: string;
  link: string;
}

async function sendEmail({ to, subject, html, purpose, link }: EmailMessage): Promise<void> {
  const { apiKey, from } = resolveConfig();

  if (isDevMode) {
    // Mirrors this codebase's existing dev-mode convention (e.g. devDb) of
    // never making live network/third-party calls outside a real deployment.
    log.info(`[dev-mode] ${purpose} link for ${to}: ${link}`);
    return;
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to,
      subject,
      html,
    }),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Resend API error (${response.status}): ${body}`);
  }
}

export async function sendPasswordResetEmail(to: string, resetUrl: string): Promise<void> {
  await sendEmail({
    to,
    subject: 'Reset your password',
    html: `<p>We received a request to reset your password.</p><p><a href="${resetUrl}">Click here to reset your password</a></p><p>This link expires in 30 minutes. If you didn't request this, you can safely ignore this email.</p>`,
    purpose: 'Password reset',
    link: resetUrl,
  });
}

export async function sendEmailChangeConfirmation(to: string, confirmUrl: string): Promise<void> {
  await sendEmail({
    to,
    subject: 'Confirm your new email',
    html: `<p>You asked to use this address for your Chess Unboxed account.</p><p><a href="${confirmUrl}">Click here to confirm your new email</a></p><p>This link expires in 24 hours. Your account keeps its current email until you confirm. If you didn't request this, you can safely ignore this email.</p>`,
    purpose: 'Email change',
    link: confirmUrl,
  });
}

/** Sent to the old address once a change completes, so a hijack doesn't go unnoticed. */
export async function sendEmailChangedNotice(to: string, newEmail: string, resetUrl: string): Promise<void> {
  const escaped = newEmail.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  await sendEmail({
    to,
    subject: 'Your email address was changed',
    html: `<p>The email address on your Chess Unboxed account was changed to <strong>${escaped}</strong>.</p><p>If this wasn't you, <a href="${resetUrl}">reset your password</a> right away and contact us.</p>`,
    purpose: 'Email changed notice',
    link: resetUrl,
  });
}

export async function sendVerificationEmail(to: string, verifyUrl: string): Promise<void> {
  await sendEmail({
    to,
    subject: 'Verify your email',
    html: `<p>Welcome to Chess Unboxed! Please confirm this is your email address.</p><p><a href="${verifyUrl}">Click here to verify your email</a></p><p>This link expires in 24 hours. If you didn't create an account, you can safely ignore this email.</p>`,
    purpose: 'Email verification',
    link: verifyUrl,
  });
}
