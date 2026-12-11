import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));

const { fetchPlayerSummaries } = await import('./playerSummaries');

describe('fetchPlayerSummaries', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    supabaseAdminMock.from.mockClear();
  });

  it('skips the query when there are no ids', async () => {
    expect(await fetchPlayerSummaries([null, undefined])).toEqual({});
    expect(supabaseAdminMock.from).not.toHaveBeenCalled();
  });

  it('looks up unique ids and falls back to username for a missing display name', async () => {
    supabaseAdminMock.queueResult(ok([{ id: 'a', username: 'alice', display_name: null }]));
    expect(await fetchPlayerSummaries(['a', 'a', null, 'gone'])).toEqual({
      a: { id: 'a', username: 'alice', display_name: 'alice' },
    });
    const builder = supabaseAdminMock.from.mock.results[0].value;
    expect(builder.in).toHaveBeenCalledWith('id', ['a', 'gone']);
    expect(builder.select).toHaveBeenCalledWith('id, username, display_name');
  });

  it('throws on a database error', async () => {
    supabaseAdminMock.queueResult(fail('db down'));
    await expect(fetchPlayerSummaries(['a'])).rejects.toThrow(/player names/);
  });
});
