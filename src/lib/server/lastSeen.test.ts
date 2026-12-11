import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));

const { touchLastSeen, LAST_SEEN_THROTTLE_MS } = await import('./lastSeen');

describe('touchLastSeen', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    supabaseAdminMock.from.mockClear();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('only writes when the stored value is older than the throttle window', async () => {
    supabaseAdminMock.queueResult(ok(null));
    const now = new Date('2026-12-11T12:00:00.000Z');
    await touchLastSeen('u1', now);

    const builder = supabaseAdminMock.from.mock.results[0].value;
    expect(supabaseAdminMock.from).toHaveBeenCalledWith('users');
    expect(builder.update).toHaveBeenCalledWith({ last_seen: now.toISOString() });
    expect(builder.eq).toHaveBeenCalledWith('id', 'u1');
    expect(builder.lt).toHaveBeenCalledWith('last_seen', new Date(now.getTime() - LAST_SEEN_THROTTLE_MS).toISOString());
  });

  it('never throws on a database error', async () => {
    supabaseAdminMock.queueResult(fail('db down'));
    await expect(touchLastSeen('u1')).resolves.toBeUndefined();
  });
});
