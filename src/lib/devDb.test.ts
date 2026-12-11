import { describe, expect, it } from 'vitest';
import { devDb } from './devDb';
import { puzzlesSeed } from '@/data/puzzles.seed';

describe('devDb', () => {
  it('seeds the curated puzzle set on load', async () => {
    const { data, error } = await devDb.from('puzzles').select('*').eq('active', true);
    expect(error).toBeNull();
    expect(data).toHaveLength(puzzlesSeed.length);
    expect(data.map((p: any) => p.slug).sort()).toEqual(puzzlesSeed.map((p) => p.slug).sort());
  });

  it('upsert inserts a new row when the onConflict column has no match', async () => {
    const { data, error } = await devDb
      .from('puzzles')
      .upsert([{ slug: 'test-upsert-new', starting_fen: '8/8/8/8/8/8/8/8 w - - 0 1', rating: 999, active: true }], {
        onConflict: 'slug',
      });
    expect(error).toBeNull();
    expect(data).toHaveLength(1);

    const { data: found } = await devDb.from('puzzles').select('*').eq('slug', 'test-upsert-new').single();
    expect(found.rating).toBe(999);
  });

  it('upsert updates the existing row in place when the onConflict column matches', async () => {
    await devDb.from('puzzles').upsert([{ slug: 'test-upsert-existing', rating: 1000, active: true }], {
      onConflict: 'slug',
    });
    const { data: firstFound } = await devDb.from('puzzles').select('*').eq('slug', 'test-upsert-existing').single();
    const originalId = firstFound.id;

    await devDb.from('puzzles').upsert([{ slug: 'test-upsert-existing', rating: 1234, active: true }], {
      onConflict: 'slug',
    });

    const { data: all } = await devDb.from('puzzles').select('*').eq('slug', 'test-upsert-existing');
    expect(all).toHaveLength(1);
    expect(all[0].id).toBe(originalId);
    expect(all[0].rating).toBe(1234);
  });

  it('is(col, null) matches null and unset columns, and works on conditional updates', async () => {
    await devDb.from('games').insert({ id: 'is-test-unset' });
    await devDb.from('games').insert({ id: 'is-test-linked', rematch_game_id: 'g2' });

    const { data: unlinked } = await devDb.from('games').update({ rematch_offered_by: 'u1' }).eq('id', 'is-test-unset').is('rematch_game_id', null).select('id');
    expect(unlinked).toHaveLength(1);

    const { data: linked } = await devDb.from('games').update({ rematch_offered_by: 'u1' }).eq('id', 'is-test-linked').is('rematch_game_id', null).select('id');
    expect(linked).toHaveLength(0);
  });

  it('delete removes only the matching rows', async () => {
    await devDb.from('games').insert({ id: 'delete-me' });
    await devDb.from('games').insert({ id: 'keep-me' });

    const { data: removed } = await devDb.from('games').delete().eq('id', 'delete-me');
    expect(removed).toHaveLength(1);

    const { data: remaining } = await devDb.from('games').select('*').eq('id', 'delete-me');
    expect(remaining).toHaveLength(0);
    const { data: kept } = await devDb.from('games').select('*').eq('id', 'keep-me');
    expect(kept).toHaveLength(1);
  });

  it('lt filters strictly below the value', async () => {
    await devDb.from('games').insert({ id: 'lt-a', created_at: '2026-01-01T00:00:00.000Z' });
    await devDb.from('games').insert({ id: 'lt-b', created_at: '2026-01-02T00:00:00.000Z' });
    const { data } = await devDb.from('games').select('*').in('id', ['lt-a', 'lt-b']).lt('created_at', '2026-01-02T00:00:00.000Z');
    expect(data.map((g: any) => g.id)).toEqual(['lt-a']);
  });

  it('gt filters strictly above the value', async () => {
    await devDb.from('games').insert({ id: 'gt-a', created_at: '2026-01-01T00:00:00.000Z' });
    await devDb.from('games').insert({ id: 'gt-b', created_at: '2026-01-02T00:00:00.000Z' });
    const { data } = await devDb.from('games').select('*').in('id', ['gt-a', 'gt-b']).gt('created_at', '2026-01-01T00:00:00.000Z');
    expect(data.map((g: any) => g.id)).toEqual(['gt-b']);
  });
});
