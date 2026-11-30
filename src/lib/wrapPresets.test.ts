import { describe, expect, it } from 'vitest';
import { WRAP_PRESETS, presetFen } from './wrapPresets';
import { STARTING_FEN, parseFen, toFen } from './wrapBoard';

describe('WRAP_PRESETS', () => {
  it('has unique ids and non-empty names and hints', () => {
    const ids = WRAP_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of WRAP_PRESETS) {
      expect(p.name.trim()).not.toBe('');
      expect(p.hint.trim()).not.toBe('');
    }
  });

  it.each(WRAP_PRESETS.map((p) => [p.id, p.fen]))('%s is a valid FEN that round-trips', (_id, fen) => {
    expect(toFen(parseFen(fen))).toBe(fen);
  });

  it('looks up a preset FEN by id', () => {
    expect(presetFen('start')).toBe(STARTING_FEN);
    expect(presetFen('ep-edge')).toBe('4k3/p7/8/7P/8/8/8/4K3 b - - 0 1');
  });
});
