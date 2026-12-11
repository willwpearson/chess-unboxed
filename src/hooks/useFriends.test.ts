import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useFriends } from './useFriends';

const DATA = {
  friends: [{ friendshipId: 'f1', presence: 'online', user: { id: 'a', username: 'ann', display_name: 'Ann', avatar_url: null, current_rating: 1200 } }],
  incoming: [],
  outgoing: [],
  challenges: [],
};
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe('useFriends', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ success: true, data: DATA })));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('loads the list', async () => {
    const { result } = renderHook(() => useFriends());
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.friends).toEqual(DATA.friends);
    expect(fetch).toHaveBeenCalledWith('/api/friends', expect.objectContaining({ credentials: 'include' }));
  });

  it('polls while visible', async () => {
    vi.useFakeTimers();
    renderHook(() => useFriends({ pollMs: 1000 }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500);
    });
    expect(vi.mocked(fetch).mock.calls.length).toBe(3);
  });

  it('does nothing when disabled', () => {
    renderHook(() => useFriends({ enabled: false }));
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps the error from a failed load', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(json({ success: false, error: 'Failed to load friends' }));
    const { result } = renderHook(() => useFriends());
    await waitFor(() => expect(result.current.error).toBe('Failed to load friends'));
  });

  it('runs each action against the right route and refreshes after success', async () => {
    const { result } = renderHook(() => useFriends());
    await waitFor(() => expect(result.current.loading).toBe(false));
    vi.mocked(fetch).mockClear();

    await act(async () => {
      expect(await result.current.sendRequest('bob')).toEqual({ ok: true, data: DATA });
    });
    expect(fetch).toHaveBeenNthCalledWith(1, '/api/friends', expect.objectContaining({ method: 'POST', body: JSON.stringify({ username: 'bob' }) }));
    expect(fetch).toHaveBeenNthCalledWith(2, '/api/friends', expect.anything());

    vi.mocked(fetch).mockClear();
    await act(async () => {
      await result.current.accept('f1');
      await result.current.remove('f1');
      await result.current.declineChallenge('l1');
    });
    const urls = vi.mocked(fetch).mock.calls.map(([url, init]) => `${(init as RequestInit)?.method ?? 'GET'} ${url}`);
    expect(urls).toEqual([
      'POST /api/friends/f1/accept',
      'GET /api/friends',
      'DELETE /api/friends/f1',
      'GET /api/friends',
      'POST /api/lobbies/l1/cancel',
      'GET /api/friends',
    ]);
  });

  it('returns errors without refreshing, and joins challenges by code', async () => {
    const { result } = renderHook(() => useFriends());
    await waitFor(() => expect(result.current.loading).toBe(false));
    vi.mocked(fetch).mockClear();

    vi.mocked(fetch).mockResolvedValueOnce(json({ success: false, error: 'No player with that username' }));
    let r: any;
    await act(async () => {
      r = await result.current.sendRequest('ghost');
    });
    expect(r).toEqual({ ok: false, error: 'No player with that username' });
    expect(fetch).toHaveBeenCalledTimes(1);

    vi.mocked(fetch).mockResolvedValueOnce(json({ success: true, data: { gameId: 'g1' } }));
    await act(async () => {
      r = await result.current.acceptChallenge('ABC123');
    });
    expect(r).toEqual({ ok: true, data: { gameId: 'g1' } });
    expect(fetch).toHaveBeenLastCalledWith('/api/lobbies/join', expect.objectContaining({ body: JSON.stringify({ code: 'ABC123' }) }));

    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await act(async () => {
      r = await result.current.accept('f1');
    });
    expect(r.ok).toBe(false);
  });
});
