// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const createClient = vi.fn((_url: string, key: string) => {
  if (!key) throw new Error('supabaseKey is required.');
  return { key };
});
vi.mock('@supabase/supabase-js', () => ({ createClient }));

describe('supabase clients', () => {
  const env = { ...process.env };

  beforeEach(() => {
    vi.resetModules();
    createClient.mockClear();
    process.env.NEXT_PUBLIC_DEV_MODE = 'false';
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
  });

  afterEach(() => {
    process.env = { ...env };
    vi.unstubAllGlobals();
  });

  it('loads in the browser without the secret key', async () => {
    delete process.env.SUPABASE_SECRET_KEY;
    const mod = await import('./supabase');
    expect(mod.supabase).toEqual({ key: 'sb_publishable_test' });
    expect(mod.supabaseAdmin).toBeNull();
    expect(createClient).toHaveBeenCalledTimes(1);
  });

  it('builds the admin client on the server', async () => {
    process.env.SUPABASE_SECRET_KEY = 'sb_secret_test';
    vi.stubGlobal('window', undefined);
    const mod = await import('./supabase');
    expect(mod.supabase).toEqual({ key: 'sb_publishable_test' });
    expect(mod.supabaseAdmin).toEqual({ key: 'sb_secret_test' });
  });
});
