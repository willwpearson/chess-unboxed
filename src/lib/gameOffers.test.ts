import { describe, expect, it } from 'vitest';
import { colorOfPlayer, declinedOffers, offerStateFromRow, rematchStatus, type OfferState } from './gameOffers';

const W = 'white-id';
const B = 'black-id';
const base = { white_player_id: W, black_player_id: B, status: 'in_progress' };
const none: OfferState = { drawOfferedBy: null, rematchOfferedBy: null, rematchGameId: null };

describe('colorOfPlayer', () => {
  it('maps player ids to colours and anything else to null', () => {
    expect(colorOfPlayer(base, W)).toBe('white');
    expect(colorOfPlayer(base, B)).toBe('black');
    expect(colorOfPlayer(base, 'someone-else')).toBeNull();
    expect(colorOfPlayer(base, null)).toBeNull();
  });
});

describe('offerStateFromRow', () => {
  it('reads both offers by colour and the rematch link', () => {
    expect(
      offerStateFromRow({ ...base, draw_offered_by: B, rematch_offered_by: W, rematch_game_id: 'g2' })
    ).toEqual({ drawOfferedBy: 'black', rematchOfferedBy: 'white', rematchGameId: 'g2' });
  });

  it('treats missing columns as no offer', () => {
    expect(offerStateFromRow(base)).toEqual(none);
  });
});

describe('declinedOffers', () => {
  it('flags my draw offer disappearing while the game continues', () => {
    expect(declinedOffers({ ...none, drawOfferedBy: 'white' }, none, base, 'white').drawDeclined).toBe(true);
  });

  it('does not flag a draw offer that ended because the draw was accepted', () => {
    const row = { ...base, status: 'completed' };
    expect(declinedOffers({ ...none, drawOfferedBy: 'white' }, none, row, 'white').drawDeclined).toBe(false);
  });

  it("ignores the opponent's offer going away", () => {
    expect(declinedOffers({ ...none, drawOfferedBy: 'black' }, none, base, 'white').drawDeclined).toBe(false);
  });

  it('flags my rematch offer disappearing with no rematch game', () => {
    const row = { ...base, status: 'completed' };
    expect(declinedOffers({ ...none, rematchOfferedBy: 'black' }, none, row, 'black').rematchDeclined).toBe(true);
  });

  it('does not flag a rematch offer that turned into a game', () => {
    const row = { ...base, status: 'completed' };
    const next = { ...none, rematchGameId: 'g2' };
    expect(declinedOffers({ ...none, rematchOfferedBy: 'black' }, next, row, 'black').rematchDeclined).toBe(false);
  });

  it('flags nothing without a perspective', () => {
    expect(declinedOffers({ ...none, drawOfferedBy: 'white' }, none, base, null)).toEqual({
      drawDeclined: false,
      rematchDeclined: false,
    });
  });
});

describe('rematchStatus', () => {
  it('covers every state, with a started rematch taking priority', () => {
    expect(rematchStatus(none, 'white', false)).toBe('available');
    expect(rematchStatus({ ...none, rematchOfferedBy: 'white' }, 'white', false)).toBe('offered');
    expect(rematchStatus({ ...none, rematchOfferedBy: 'black' }, 'white', false)).toBe('incoming');
    expect(rematchStatus(none, 'white', true)).toBe('declined');
    expect(rematchStatus({ ...none, rematchOfferedBy: 'black', rematchGameId: 'g2' }, 'white', true)).toBe('starting');
  });
});
