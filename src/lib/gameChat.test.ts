import { describe, expect, it } from 'vitest';
import { CHAT_MAX_LENGTH, defaultChatEnabled, normalizeChatMessage } from './gameChat';

describe('normalizeChatMessage', () => {
  it('trims and collapses whitespace, and turns control characters into spaces', () => {
    expect(normalizeChatMessage('  good   game \n\t well played  ')).toBe('good game well played');
    expect(normalizeChatMessage('gg\u0000\u0007!')).toBe('gg !');
  });

  it('rejects empty and over-long messages', () => {
    expect(normalizeChatMessage('   \n ')).toBeNull();
    expect(normalizeChatMessage('a'.repeat(CHAT_MAX_LENGTH))).toHaveLength(CHAT_MAX_LENGTH);
    expect(normalizeChatMessage('a'.repeat(CHAT_MAX_LENGTH + 1))).toBeNull();
  });

  it('leaves markup as plain text (React escapes it when rendering)', () => {
    expect(normalizeChatMessage('<b>hi</b>')).toBe('<b>hi</b>');
  });
});

describe('defaultChatEnabled', () => {
  it('is on with friends and off with strangers', () => {
    expect(defaultChatEnabled(true)).toBe(true);
    expect(defaultChatEnabled(false)).toBe(false);
  });
});
