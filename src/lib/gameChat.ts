/** Shared rules for in-game chat (client and server). */

export const CHAT_MAX_LENGTH = 200;
/** Most messages returned by one chat GET. */
export const CHAT_PAGE_LIMIT = 200;
/** How often an open, enabled chat checks for new messages. */
export const CHAT_POLL_MS = 3000;

export interface ChatMessage {
  id: string;
  sender_id: string;
  body: string;
  created_at: string;
}

/**
 * Tidies a message before sending or storing: control characters become
 * spaces, runs of whitespace collapse, ends are trimmed. Returns null if
 * nothing is left or it's over CHAT_MAX_LENGTH.
 */
export function normalizeChatMessage(text: string): string | null {
  // eslint-disable-next-line no-control-regex
  const cleaned = text.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.length > CHAT_MAX_LENGTH) return null;
  return cleaned;
}

/** Chat starts on with friends and off with everyone else. */
export function defaultChatEnabled(opponentIsFriend: boolean): boolean {
  return opponentIsFriend;
}
