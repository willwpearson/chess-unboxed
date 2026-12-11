import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseAdminMock, ok, fail } from '@/lib/supabase.test-utils';

const supabaseAdminMock = createSupabaseAdminMock();
vi.mock('@/lib/supabase', () => ({ supabaseAdmin: supabaseAdminMock }));

const { listFriendships, findFriendship, areFriends, loadOwnFriendship, otherUserId, FriendsQueryError } = await import('./friends');

const row = (o: Record<string, any> = {}) => ({
  id: 'f1',
  created_at: '2026-12-01T00:00:00.000Z',
  requester_id: 'a',
  addressee_id: 'b',
  status: 'accepted',
  accepted_at: null,
  ...o,
});
const builders = () => supabaseAdminMock.from.mock.results.map((r) => r.value);

describe('friends server helpers', () => {
  beforeEach(() => {
    supabaseAdminMock.reset();
    supabaseAdminMock.from.mockClear();
  });

  it('lists rows from both directions without building an .or() filter', async () => {
    supabaseAdminMock.queueResults([ok([row()]), ok([row({ id: 'f2', requester_id: 'c', addressee_id: 'a' })])]);
    expect((await listFriendships('a')).map((r) => r.id)).toEqual(['f1', 'f2']);
    expect(builders()[0].eq).toHaveBeenCalledWith('requester_id', 'a');
    expect(builders()[1].eq).toHaveBeenCalledWith('addressee_id', 'a');
    expect(builders().every((b) => b.or.mock.calls.length === 0)).toBe(true);
  });

  it('throws a FriendsQueryError on a database error', async () => {
    supabaseAdminMock.queueResult(fail('db down'));
    await expect(listFriendships('a')).rejects.toBeInstanceOf(FriendsQueryError);
  });

  it('finds the pair in either direction', async () => {
    supabaseAdminMock.queueResults([ok([]), ok([row({ requester_id: 'b', addressee_id: 'a' })])]);
    expect((await findFriendship('a', 'b'))?.requester_id).toBe('b');
    expect(builders()[1].eq).toHaveBeenCalledWith('requester_id', 'b');
    expect(builders()[1].eq).toHaveBeenCalledWith('addressee_id', 'a');

    supabaseAdminMock.queueResults([ok([]), ok([])]);
    expect(await findFriendship('a', 'b')).toBeNull();
  });

  it('counts only accepted rows as friends', async () => {
    supabaseAdminMock.queueResult(ok([row()]));
    expect(await areFriends('a', 'b')).toBe(true);
    supabaseAdminMock.queueResult(ok([row({ status: 'pending' })]));
    expect(await areFriends('a', 'b')).toBe(false);
  });

  it("hides rows the user isn't part of", async () => {
    supabaseAdminMock.queueResult(ok(row()));
    expect(await loadOwnFriendship('f1', 'b')).toMatchObject({ id: 'f1' });
    supabaseAdminMock.queueResult(ok(row()));
    expect(await loadOwnFriendship('f1', 'stranger')).toBeNull();
    supabaseAdminMock.queueResult(fail('not found'));
    expect(await loadOwnFriendship('f1', 'a')).toBeNull();
  });

  it('otherUserId picks the other side', () => {
    expect(otherUserId(row(), 'a')).toBe('b');
    expect(otherUserId(row(), 'b')).toBe('a');
  });
});
