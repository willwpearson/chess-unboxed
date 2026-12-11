/** Shared shapes for the friends list (GET /api/friends) and presence rules. */

/** How long after a user was last seen we still call them online. */
export const ONLINE_WINDOW_MS = 2 * 60 * 1000;

export type Presence = 'online' | 'in_game' | 'offline';

export interface PresenceInput {
  lastSeen: string | null;
  showOnlineStatus: boolean;
  inGame: boolean;
}

/**
 * A user's status as their friends see it. Anyone who has turned off
 * "show online status" always reads as offline, including while playing.
 */
export function presenceOf({ lastSeen, showOnlineStatus, inGame }: PresenceInput, now = Date.now()): Presence {
  if (!showOnlineStatus || !lastSeen) return 'offline';
  const seenAt = Date.parse(lastSeen);
  if (Number.isNaN(seenAt) || now - seenAt > ONLINE_WINDOW_MS) return 'offline';
  return inGame ? 'in_game' : 'online';
}

export interface FriendUser {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  current_rating: number;
}

export interface FriendEntry {
  friendshipId: string;
  user: FriendUser;
  presence: Presence;
}

export interface FriendRequestEntry {
  friendshipId: string;
  user: FriendUser;
  created_at: string;
}

export interface ChallengeEntry {
  lobbyId: string;
  inviteCode: string;
  from: FriendUser;
  initial_time_sec: number | null;
  increment_sec: number | null;
  expires_at: string;
}

export interface FriendsData {
  friends: FriendEntry[];
  incoming: FriendRequestEntry[];
  outgoing: FriendRequestEntry[];
  challenges: ChallengeEntry[];
}

const PRESENCE_ORDER: Record<Presence, number> = { online: 0, in_game: 1, offline: 2 };

/** Online friends first, then in a game, then offline; by name within each. */
export function sortFriends(friends: FriendEntry[]): FriendEntry[] {
  return [...friends].sort(
    (a, b) =>
      PRESENCE_ORDER[a.presence] - PRESENCE_ORDER[b.presence] ||
      a.user.display_name.localeCompare(b.user.display_name, undefined, { sensitivity: 'base' })
  );
}
