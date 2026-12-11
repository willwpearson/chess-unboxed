import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useGameChat } from './useGameChat';

const msg = (id: string, created_at = `2026-12-11T12:00:0${id.slice(-1)}.000Z`) => ({ id, sender_id: 'me', body: `m ${id}`, created_at });
const json = (body: unknown) => Promise.resolve({ json: () => Promise.resolve(body) } as Response);

let fetchMock: ReturnType<typeof vi.fn>;

function respond(first: { messages?: any[]; opponentIsFriend?: boolean }, { polls = [] as any[][], send = null as any } = {}) {
  fetchMock.mockImplementation((url: string, init?: RequestInit) => {
    if (init?.method === 'POST') return json(send ?? { success: true, data: { message: msg('s1') } });
    if (url.includes('?after=')) return json({ success: true, data: { messages: polls.shift() ?? [] } });
    return json({ success: true, data: { messages: first.messages ?? [], opponentIsFriend: first.opponentIsFriend ?? false } });
  });
}

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  window.localStorage.clear();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('useGameChat', () => {
  it('starts off against a stranger and does not poll while off', async () => {
    respond({ opponentIsFriend: false });
    const { result } = renderHook(() => useGameChat('g1', { pollMs: 10 }));
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.enabled).toBe(false);
    expect(result.current.opponentIsFriend).toBe(false);
    await new Promise((r) => setTimeout(r, 40));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('starts on with a friend, loads history and polls for newer messages', async () => {
    respond({ opponentIsFriend: true, messages: [msg('m1')] }, { polls: [[msg('m2')], [msg('m2')]] });
    const { result } = renderHook(() => useGameChat('g1', { pollMs: 10 }));
    await waitFor(() => expect(result.current.enabled).toBe(true));
    await waitFor(() => expect(result.current.messages.map((m) => m.id)).toEqual(['m1', 'm2']));
    // Overlapping polls don't duplicate a message.
    await new Promise((r) => setTimeout(r, 40));
    expect(result.current.messages.map((m) => m.id)).toEqual(['m1', 'm2']);
    const pollUrl = fetchMock.mock.calls.find(([u]) => String(u).includes('?after='))![0];
    expect(pollUrl).toBe(`/api/games/g1/chat?after=${encodeURIComponent(msg('m1').created_at)}`);
  });

  it("remembers this player's choice for the game over the default", async () => {
    respond({ opponentIsFriend: false });
    const first = renderHook(() => useGameChat('g1', { pollMs: 1000 }));
    await waitFor(() => expect(first.result.current.ready).toBe(true));
    act(() => first.result.current.setEnabled(true));
    expect(first.result.current.enabled).toBe(true);
    first.unmount();

    const again = renderHook(() => useGameChat('g1', { pollMs: 1000 }));
    await waitFor(() => expect(again.result.current.ready).toBe(true));
    expect(again.result.current.enabled).toBe(true);

    respond({ opponentIsFriend: true });
    window.localStorage.setItem('chat-enabled:g2', 'false');
    const muted = renderHook(() => useGameChat('g2', { pollMs: 1000 }));
    await waitFor(() => expect(muted.result.current.ready).toBe(true));
    expect(muted.result.current.enabled).toBe(false);
  });

  it('sends a tidied message and appends it', async () => {
    respond({ opponentIsFriend: true });
    const { result } = renderHook(() => useGameChat('g1', { pollMs: 1000 }));
    await waitFor(() => expect(result.current.enabled).toBe(true));

    let sent = false;
    await act(async () => {
      sent = await result.current.send('  hello   there ');
    });
    expect(sent).toBe(true);
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!;
    expect(JSON.parse(post[1].body)).toEqual({ body: 'hello there' });
    expect(result.current.messages.map((m) => m.id)).toEqual(['s1']);
  });

  it("won't send while muted or an empty message, and shows the server's error", async () => {
    respond({ opponentIsFriend: false }, { send: { success: false, error: "You're sending messages too quickly" } });
    const { result } = renderHook(() => useGameChat('g1', { pollMs: 1000 }));
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(await result.current.send('hi')).toBe(false);

    act(() => result.current.setEnabled(true));
    expect(await result.current.send('   ')).toBe(false);
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);

    await act(async () => {
      await result.current.send('hi');
    });
    expect(result.current.error).toBe("You're sending messages too quickly");
  });
});
