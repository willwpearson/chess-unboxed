import { describe, expect, it } from 'vitest';
import { ratingResultFromRow } from './ratingResult';

const ratedRow = { time_control: 'rapid', rating_change_white: 15, rating_change_black: -15 };

describe('ratingResultFromRow', () => {
  it("reads white's change", () => {
    expect(ratingResultFromRow(ratedRow, 'white')).toEqual({ delta: 15, timeControl: 'rapid' });
  });

  it("reads black's change", () => {
    expect(ratingResultFromRow(ratedRow, 'black')).toEqual({ delta: -15, timeControl: 'rapid' });
  });

  it('keeps a zero change (a rated draw between equals) rather than treating it as missing', () => {
    expect(ratingResultFromRow({ ...ratedRow, rating_change_white: 0 }, 'white')).toEqual({ delta: 0, timeControl: 'rapid' });
  });

  it('is null before the server has written the change, or for unrated games', () => {
    expect(ratingResultFromRow({ time_control: 'blitz', rating_change_white: null }, 'white')).toBeNull();
    expect(ratingResultFromRow({}, 'black')).toBeNull();
  });

  it('is null without a perspective', () => {
    expect(ratingResultFromRow(ratedRow, null)).toBeNull();
  });

  it('allows a missing time control', () => {
    expect(ratingResultFromRow({ rating_change_black: 4 }, 'black')).toEqual({ delta: 4, timeControl: null });
  });
});
