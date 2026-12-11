import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { GameChat } from './GameChat';
import type { GameChat as GameChatState } from '@/hooks/useGameChat';

function chat(overrides: Partial<GameChatState> = {}): GameChatState {
  return {
    messages: [],
    ready: true,
    enabled: true,
    setEnabled: vi.fn(),
    opponentIsFriend: true,
    send: vi.fn().mockResolvedValue(true),
    sending: false,
    error: null,
    ...overrides,
  };
}

const msg = (id: string, sender_id: string, body: string) => ({ id, sender_id, body, created_at: '2026-12-11T12:00:00.000Z' });

describe('GameChat', () => {
  it('renders nothing until the chat has loaded', () => {
    const { container } = render(<GameChat chat={chat({ ready: false })} myUserId="me" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('explains why chat is off with a stranger and lets the player turn it on', () => {
    const state = chat({ enabled: false, opponentIsFriend: false });
    render(<GameChat chat={state} myUserId="me" />);
    expect(screen.getByText(/off for players who aren't your friends/i)).toBeInTheDocument();
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /turn on chat/i }));
    expect(state.setEnabled).toHaveBeenCalledWith(true);
  });

  it('says a muted chat with a friend is muted', () => {
    render(<GameChat chat={chat({ enabled: false })} myUserId="me" />);
    expect(screen.getByText('Chat is muted.')).toBeInTheDocument();
  });

  it('labels messages as yours or the opponent’s and renders markup as text', () => {
    render(
      <GameChat
        chat={chat({ messages: [msg('1', 'me', 'hi'), msg('2', 'them', '<b>gg</b>')] })}
        myUserId="me"
      />
    );
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('You: hi');
    expect(items[1]).toHaveTextContent('Opponent: <b>gg</b>');
    expect(items[1].querySelector('b')).toBeNull();
  });

  it('sends the draft, clears it on success and keeps it on failure', async () => {
    const state = chat();
    render(<GameChat chat={state} myUserId="me" />);
    const input = screen.getByLabelText('Message') as HTMLInputElement;
    const sendButton = screen.getByRole('button', { name: 'Send message' });
    expect(sendButton).toBeDisabled();

    fireEvent.change(input, { target: { value: 'good luck' } });
    fireEvent.click(sendButton);
    expect(state.send).toHaveBeenCalledWith('good luck');
    await waitFor(() => expect(input.value).toBe(''));

    vi.mocked(state.send).mockResolvedValue(false);
    fireEvent.change(input, { target: { value: 'again' } });
    fireEvent.click(sendButton);
    await waitFor(() => expect(state.send).toHaveBeenCalledWith('again'));
    expect(input.value).toBe('again');
  });

  it('mutes, and shows a send error', () => {
    const state = chat({ error: 'Failed to send message' });
    render(<GameChat chat={state} myUserId="me" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Failed to send message');
    fireEvent.click(screen.getByRole('button', { name: 'Mute chat' }));
    expect(state.setEnabled).toHaveBeenCalledWith(false);
  });
});
