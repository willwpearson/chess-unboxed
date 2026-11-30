/**
 * Named wrap edge-case positions, shared by the rules tests
 * (wrapBoard.test.ts) and the dev position loader (/dev/board) so the
 * positions QA'd by hand are exactly the ones the tests pin down.
 */

import { STARTING_FEN } from './wrapBoard';

export interface WrapPreset {
  id: string;
  name: string;
  fen: string;
  /** What to try from this position. */
  hint: string;
}

export const WRAP_PRESETS = [
  {
    id: 'start',
    name: 'Starting position',
    fen: STARTING_FEN,
    hint: 'Standard start. Knights can already jump across the edge once the pawns move.',
  },
  {
    id: 'ep-edge',
    name: 'En passant across the edge',
    fen: '4k3/p7/8/7P/8/8/8/4K3 b - - 0 1',
    hint: 'Play a7-a5, then h5xa6 takes en passant across the a/h seam.',
  },
  {
    id: 'ep-exposes-king',
    name: 'En passant that exposes the king',
    fen: '4k3/5p2/8/N1r3PK/8/8/8/8 b - - 0 1',
    hint: 'After f7-f5, gxf6 e.p. is illegal: it opens the rank from c5 to the king on h5.',
  },
  {
    id: 'castle-blocked-wrap',
    name: 'Castling blocked through the wrap',
    fen: 'r3k2r/8/8/8/8/b7/8/R3K2R w KQkq - 0 1',
    hint: 'Ba3 hits g1 via h2, so O-O is illegal. O-O-O is still fine.',
  },
  {
    id: 'castle-open',
    name: 'Castling both ways',
    fen: 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1',
    hint: 'Both sides can castle either way.',
  },
  {
    id: 'rook-long-way',
    name: 'Rook takes the long way round',
    fen: '7k/8/8/8/2pR4/8/8/7K w - - 0 1',
    hint: 'c4 blocks the short way, but Rd4 can still reach b4 and a4 going right round the edge.',
  },
  {
    id: 'knight-seam',
    name: 'Knight jumps across the seam',
    fen: '4k3/8/8/8/8/8/8/N3K3 w - - 0 1',
    hint: 'Na1 can go to g2 and h3 as well as b3 and c2.',
  },
  {
    id: 'check-round-back',
    name: 'Check round the back',
    fen: '4k3/8/8/8/K1P2r2/8/8/8 w - - 0 1',
    hint: 'White is in check from Rf4 via g4 and h4, even though c4 blocks the direct line.',
  },
  {
    id: 'pin-through-seam',
    name: 'Pin through the seam',
    fen: '7k/8/8/8/8/8/8/NK2n1r1 w - - 0 1',
    hint: 'Na1 is pinned to Kb1 by Rg1 through h1. It has no legal moves.',
  },
  {
    id: 'back-rank-escape',
    name: 'Back-rank check with a wrapped flight',
    fen: 'k7/pp6/8/8/8/8/8/4R1K1 w - - 0 1',
    hint: 'Re8+ is not mate: the king escapes to h7 across the edge.',
  },
  {
    id: 'back-rank-mate',
    name: 'Back-rank mate',
    fen: 'k7/pp5p/8/8/8/8/8/4R1K1 w - - 0 1',
    hint: 'Re8# — the rook also covers h8, and h7 is blocked.',
  },
  {
    id: 'wrap-stalemate',
    name: 'Wrap-only stalemate',
    fen: '3k4/8/8/8/8/2b5/5q2/7K w - - 0 1',
    hint: 'White to move has no legal moves: a1 (the wrapped escape) is covered by Bc3.',
  },
  {
    id: 'promotion-wrap',
    name: 'Promotion with a wrapped capture',
    fen: '7r/P3k3/8/8/8/8/8/4K3 w - - 0 1',
    hint: 'a7 can promote on a8, or capture on h8 across the edge.',
  },
] as const satisfies readonly WrapPreset[];

export type WrapPresetId = (typeof WRAP_PRESETS)[number]['id'];

export function presetFen(id: WrapPresetId): string {
  return WRAP_PRESETS.find((p) => p.id === id)!.fen;
}
