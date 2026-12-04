import type { PieceColor } from '@/types/game';

interface OfferRow {
  white_player_id?: string | null;
  black_player_id?: string | null;
  status?: string | null;
  draw_offered_by?: string | null;
  rematch_offered_by?: string | null;
  rematch_game_id?: string | null;
}

export interface OfferState {
  drawOfferedBy: PieceColor | null;
  rematchOfferedBy: PieceColor | null;
  rematchGameId: string | null;
}

/** Which colour a user id plays in this game, or null if neither. */
export function colorOfPlayer(row: OfferRow, userId: string | null | undefined): PieceColor | null {
  if (!userId) return null;
  if (userId === row.white_player_id) return 'white';
  if (userId === row.black_player_id) return 'black';
  return null;
}

/** Draw and rematch offers on a `games` row, expressed by colour. */
export function offerStateFromRow(row: OfferRow): OfferState {
  return {
    drawOfferedBy: colorOfPlayer(row, row.draw_offered_by),
    rematchOfferedBy: colorOfPlayer(row, row.rematch_offered_by),
    rematchGameId: row.rematch_game_id ?? null,
  };
}

/**
 * Whether an offer I made has just been turned down: it was mine before this
 * update and is gone now, without the thing it asked for happening (the game
 * still running for a draw, no rematch game for a rematch).
 */
export function declinedOffers(
  previous: OfferState,
  next: OfferState,
  row: OfferRow,
  myColor: PieceColor | null
): { drawDeclined: boolean; rematchDeclined: boolean } {
  if (!myColor) return { drawDeclined: false, rematchDeclined: false };
  return {
    drawDeclined: previous.drawOfferedBy === myColor && next.drawOfferedBy === null && row.status === 'in_progress',
    rematchDeclined: previous.rematchOfferedBy === myColor && next.rematchOfferedBy === null && next.rematchGameId === null,
  };
}

export type RematchStatus = 'available' | 'offered' | 'incoming' | 'declined' | 'starting';

/** What the rematch controls should show for this player. */
export function rematchStatus(state: OfferState, myColor: PieceColor | null, declined: boolean): RematchStatus {
  if (state.rematchGameId) return 'starting';
  if (state.rematchOfferedBy && state.rematchOfferedBy === myColor) return 'offered';
  if (state.rematchOfferedBy) return 'incoming';
  if (declined) return 'declined';
  return 'available';
}
