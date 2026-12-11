import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase';
import { loadGameForPlayer } from '@/lib/server/playerGame';
import { gameLogContext } from '@/lib/server/gameLogContext';
import { areFriends } from '@/lib/server/friends';
import { rateLimit } from '@/lib/rateLimit';
import { createLogger } from '@/lib/logger';
import { CHAT_MAX_LENGTH, CHAT_PAGE_LIMIT, normalizeChatMessage, type ChatMessage } from '@/lib/gameChat';

const log = createLogger('api/games/[gameId]/chat');

const MESSAGE_COLUMNS = 'id, sender_id, body, created_at';

const afterSchema = z.string().datetime({ offset: true }).optional();
const postSchema = z.object({ body: z.string().max(CHAT_MAX_LENGTH * 4) });

function noChat() {
  return NextResponse.json({ success: false, error: 'There is no chat in bot games' }, { status: 409 });
}

/**
 * GET /api/games/[gameId]/chat?after=<iso>
 * Messages in this game, oldest first; with `after`, only newer ones (the
 * client's poll). The first load (no `after`) also says whether the
 * opponent is a friend, which sets whether chat starts on. Players only.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ gameId: string }> }) {
  const { gameId } = await params;
  const after = afterSchema.safeParse(request.nextUrl.searchParams.get('after') ?? undefined);
  if (!after.success) {
    return NextResponse.json({ success: false, error: 'Invalid cursor' }, { status: 400 });
  }

  const loaded = await loadGameForPlayer(request, gameId);
  if (!loaded.ok) return loaded.response;
  const { game, userId, opponentId } = loaded.value;
  if (!opponentId) return noChat();

  try {
    let query = supabaseAdmin
      .from('game_messages')
      .select(MESSAGE_COLUMNS)
      .eq('game_id', game.id)
      .order('created_at', { ascending: true });
    if (after.data) query = query.gt('created_at', after.data);
    const { data, error } = await query.limit(CHAT_PAGE_LIMIT);
    if (error) throw error;

    let opponentIsFriend: boolean | undefined;
    if (!after.data) {
      try {
        opponentIsFriend = await areFriends(userId, opponentId);
      } catch (err) {
        // Not knowing just means chat starts off, the safe default.
        log.warn('Friend check failed', { err, ...gameLogContext(game) });
        opponentIsFriend = false;
      }
    }

    return NextResponse.json({
      success: true,
      data: { messages: (data ?? []) as ChatMessage[], ...(opponentIsFriend === undefined ? {} : { opponentIsFriend }) },
    });
  } catch (err) {
    log.error('Failed to load chat', { err, ...gameLogContext(game) });
    return NextResponse.json({ success: false, error: 'Failed to load chat' }, { status: 500 });
  }
}

/** POST /api/games/[gameId]/chat { body }: send a message. Players only. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ gameId: string }> }) {
  const { gameId } = await params;

  const loaded = await loadGameForPlayer(request, gameId);
  if (!loaded.ok) return loaded.response;
  const { game, userId, opponentId } = loaded.value;
  if (!opponentId) return noChat();

  const { allowed, retryAfterSeconds } = rateLimit(`game-chat:${userId}`, 20, 60 * 1000);
  if (!allowed) {
    return NextResponse.json(
      { success: false, error: "You're sending messages too quickly" },
      { status: 429, headers: retryAfterSeconds ? { 'Retry-After': String(retryAfterSeconds) } : undefined }
    );
  }

  let text: string | null = null;
  try {
    text = normalizeChatMessage(postSchema.parse(await request.json()).body);
  } catch {
    text = null;
  }
  if (!text) {
    return NextResponse.json(
      { success: false, error: `Messages must be 1 to ${CHAT_MAX_LENGTH} characters` },
      { status: 400 }
    );
  }

  try {
    const { data, error } = await supabaseAdmin
      .from('game_messages')
      .insert({ game_id: game.id, sender_id: userId, body: text })
      .select(MESSAGE_COLUMNS)
      .single();
    if (error || !data) throw error ?? new Error('Insert returned no row');
    return NextResponse.json({ success: true, data: { message: data as ChatMessage } });
  } catch (err) {
    log.error('Failed to send chat message', { err, ...gameLogContext(game) });
    return NextResponse.json({ success: false, error: 'Failed to send message' }, { status: 500 });
  }
}
