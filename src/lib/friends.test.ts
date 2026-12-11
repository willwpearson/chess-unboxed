import { describe, expect, it } from 'vitest';
import { ONLINE_WINDOW_MS, presenceOf, sortFriends, type FriendEntry, type Presence } from './friends';

const NOW = Date.parse('2026-12-11T12:00:00.000Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();

describe('presenceOf', () => {
  it('is online when seen within the window, in a game if playing', () => {
    expect(presenceOf({ lastSeen: ago(30_000), showOnlineStatus: true, inGame: false }, NOW)).toBe('online');
    expect(presenceOf({ lastSeen: ago(ONLINE_WINDOW_MS), showOnlineStatus: true, inGame: true }, NOW)).toBe('in_game');
  });

  it('is offline once the window has passed, even with a game still marked in progress', () => {
    expect(presenceOf({ lastSeen: ago(ONLINE_WINDOW_MS + 1), showOnlineStatus: true, inGame: true }, NOW)).toBe('offline');
  });

  it('is always offline for users who hide their status, or were never seen', () => {
    expect(presenceOf({ lastSeen: ago(0), showOnlineStatus: false, inGame: true }, NOW)).toBe('offline');
    expect(presenceOf({ lastSeen: null, showOnlineStatus: true, inGame: false }, NOW)).toBe('offline');
    expect(presenceOf({ lastSeen: 'not a date', showOnlineStatus: true, inGame: false }, NOW)).toBe('offline');
  });
});

describe('sortFriends', () => {
  const entry = (name: string, presence: Presence): FriendEntry => ({
    friendshipId: name,
    presence,
    user: { id: name, username: name, display_name: name, avatar_url: null, current_rating: 1200 },
  });

  it('puts online first, then in a game, then offline, by name within each', () => {
    const sorted = sortFriends([entry('zed', 'offline'), entry('amy', 'in_game'), entry('Bob', 'online'), entry('al', 'online'), entry('cat', 'offline')]);
    expect(sorted.map((f) => f.friendshipId)).toEqual(['al', 'Bob', 'amy', 'cat', 'zed']);
  });
});
