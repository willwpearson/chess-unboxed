import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const originalEnv = { ...process.env };

async function importEmail() {
  vi.resetModules();
  return import('./email');
}

describe('sendPasswordResetEmail', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('in dev mode, logs the link and never calls fetch', async () => {
    process.env.NEXT_PUBLIC_DEV_MODE = 'true';
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
    const fetchSpy = vi.spyOn(global, 'fetch');
    const logSpy = vi.spyOn(console, 'info').mockImplementation(() => {});

    const { sendPasswordResetEmail } = await importEmail();
    await sendPasswordResetEmail('user@example.com', 'https://app.test/reset-password?token=abc');

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('user@example.com'));
  });

  it('outside dev mode, throws if RESEND_API_KEY/EMAIL_FROM are unset', async () => {
    process.env.NEXT_PUBLIC_DEV_MODE = 'false';
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;

    const { sendPasswordResetEmail } = await importEmail();
    await expect(
      sendPasswordResetEmail('user@example.com', 'https://app.test/reset-password?token=abc')
    ).rejects.toThrow();
  });

  it('outside dev mode, POSTs to the Resend API with the right payload', async () => {
    process.env.NEXT_PUBLIC_DEV_MODE = 'false';
    process.env.RESEND_API_KEY = 'test-key';
    process.env.EMAIL_FROM = 'noreply@example.com';

    const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ id: 'email-1' }), { status: 200 })
    );

    const { sendPasswordResetEmail } = await importEmail();
    await sendPasswordResetEmail('user@example.com', 'https://app.test/reset-password?token=abc');

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer test-key' });
    const body = JSON.parse(init?.body as string);
    expect(body.from).toBe('noreply@example.com');
    expect(body.to).toBe('user@example.com');
    expect(body.html).toContain('https://app.test/reset-password?token=abc');
  });

  it('throws when the Resend API returns a non-2xx response', async () => {
    process.env.NEXT_PUBLIC_DEV_MODE = 'false';
    process.env.RESEND_API_KEY = 'test-key';
    process.env.EMAIL_FROM = 'noreply@example.com';

    vi.spyOn(global, 'fetch').mockResolvedValue(
      new Response('bad request', { status: 400 })
    );

    const { sendPasswordResetEmail } = await importEmail();
    await expect(
      sendPasswordResetEmail('user@example.com', 'https://app.test/reset-password?token=abc')
    ).rejects.toThrow(/Resend API error/);
  });
});

describe('sendVerificationEmail', () => {
  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('in dev mode, logs the verification link and never calls fetch', async () => {
    process.env.NEXT_PUBLIC_DEV_MODE = 'true';
    const fetchSpy = vi.spyOn(global, 'fetch');
    const logSpy = vi.spyOn(console, 'info').mockImplementation(() => {});

    const { sendVerificationEmail } = await importEmail();
    await sendVerificationEmail('user@example.com', 'https://app.test/verify-email?token=abc');

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('verify-email?token=abc'));
  });

  it('outside dev mode, sends a verification email containing the link', async () => {
    process.env.NEXT_PUBLIC_DEV_MODE = 'false';
    process.env.RESEND_API_KEY = 'test-key';
    process.env.EMAIL_FROM = 'noreply@example.com';
    const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));

    const { sendVerificationEmail } = await importEmail();
    await sendVerificationEmail('user@example.com', 'https://app.test/verify-email?token=abc');

    const payload = JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
    expect(payload).toMatchObject({ to: 'user@example.com', subject: 'Verify your email', from: 'noreply@example.com' });
    expect(payload.html).toContain('https://app.test/verify-email?token=abc');
  });
});

describe('email change messages', () => {
  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  function liveSend() {
    process.env.NEXT_PUBLIC_DEV_MODE = 'false';
    process.env.RESEND_API_KEY = 'test-key';
    process.env.EMAIL_FROM = 'noreply@example.com';
    const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    return () => JSON.parse((fetchSpy.mock.calls[0][1] as RequestInit).body as string);
  }

  it('sends the confirmation link to the new address', async () => {
    const payload = liveSend();
    const { sendEmailChangeConfirmation } = await importEmail();
    await sendEmailChangeConfirmation('new@example.com', 'https://app.test/verify-email?token=abc');
    expect(payload()).toMatchObject({ to: 'new@example.com', subject: 'Confirm your new email' });
    expect(payload().html).toContain('https://app.test/verify-email?token=abc');
  });

  it('tells the old address what it changed to, with the address HTML-escaped', async () => {
    const payload = liveSend();
    const { sendEmailChangedNotice } = await importEmail();
    await sendEmailChangedNotice('old@example.com', '<b>x</b>@example.com', 'https://app.test/forgot-password');
    expect(payload()).toMatchObject({ to: 'old@example.com', subject: 'Your email address was changed' });
    expect(payload().html).toContain('&#60;b&#62;x&#60;/b&#62;@example.com');
    expect(payload().html).not.toContain('<b>x</b>');
    expect(payload().html).toContain('https://app.test/forgot-password');
  });
});
