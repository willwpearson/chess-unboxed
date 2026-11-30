# Chess Unboxed — Wraparound Rules Spec

This is the authoritative rule set for the `unboxed` variant. The engine
(`src/lib/wrapBoard.ts`, wrapped by `WraparoundChessEngine` in
`src/lib/chessEngine.ts`) implements exactly this document; if the two
disagree, that is a bug in one of them.

## 1. Board topology

- The board is a **cylinder**: files `a` and `h` are adjacent. Moving one file
  left from `a` lands on `h`; moving one file right from `h` lands on `a`.
- Ranks **never** wrap. Rank 1 and rank 8 are hard edges.
- Square colours stay consistent across the seam (8 files is even), so `a1`
  (dark) sits next to `h1` (light) exactly like any other pair of neighbours.

Everything below follows from "file arithmetic is modulo 8, rank arithmetic is
bounded".

## 2. Piece movement

All pieces otherwise move exactly as in standard chess. A move is legal only
if it does not leave the mover's own king attacked (attacks also use the
wrapped geometry).

### Rook (and the rook half of the queen)

- **Along a file** (vertical): standard, stops at ranks 1/8.
- **Along a rank** (horizontal): the rook may slide **either way round** —
  leftwards or rightwards — crossing the a/h seam as often as the path is
  clear. Each direction is an independent ray that stops at the first piece
  (capturing it if it is an enemy).
- **Looping slider rule:** a ray stops when it would return to the moving
  piece's own square. On an otherwise empty rank a rook therefore reaches all
  7 other squares of the rank (from both sides), and never "passes through
  itself".
- If a target square is reachable both ways, that is still **one** move. For
  display, the path recorded is the shorter clear one (ties go rightwards).

### Bishop (and the bishop half of the queen)

- Diagonals continue across the seam: from `a3`, the up-left diagonal is
  `h4, g5, f6, …`.
- Rays stop at ranks 1/8, so a diagonal can never loop back to its origin.
- Because diagonals wrap, the same square can sit on two different diagonals
  from one origin when it is exactly 4 files away (e.g. `a1→e5` directly, or
  `a1→h2→g3→f4→e5`). Either clear path makes the move legal; it is one move.

### Knight

- Jumps wrap: from `a1` a knight reaches `b3, c2` and also `h3, g2`.

### King

- Adjacency wraps: a king on `a4` is adjacent to `h3, h4, h5`. Kings may never
  be adjacent, including across the seam.

### Pawn

- Forward moves (single and double step) are vertical and never wrap.
- Diagonal captures wrap: a white pawn on `a4` captures on `b5` or `h5`.
- **Promotion** is mandatory on reaching the last rank, to queen, rook, bishop
  or knight. If a client omits the promotion piece, the engine promotes to a
  queen (matches chess.js behaviour).

## 3. Special moves

### Castling

- Standard geometry only: king `e1→g1` with rook `h1→f1` (kingside), king
  `e1→c1` with rook `a1→d1` (queenside); mirrored for black on rank 8. There is
  **no castling across the seam**.
- Requires the usual rights (neither the king nor that rook has moved; rights
  are also lost when the rook is captured on its home square).
- Squares strictly between king and rook must be empty (`f1, g1` /
  `b1, c1, d1`).
- The king may not castle out of, through, or into check: `e1, f1, g1` (or
  `e1, d1, c1`) must not be attacked — **using wrapped attacks**. Example: a
  black bishop on `a3` attacks `g1` through the seam (`a3→h2→g1`), so white
  may not castle kingside even though the bishop has no standard-chess line
  to `g1`.

### En passant

- After a pawn's double step, an enemy pawn standing beside the landing
  square — **with adjacency wrapping** — may capture it en passant on the very
  next move. Example: black plays `a7→a5`; a white pawn on `h5` may capture
  `h5→a6`, removing the pawn on `a5`.
- The FEN en passant field is set only when such a capture is pseudo-legally
  available (so repetition detection isn't fooled by phantom targets).

## 4. Check, mate and stalemate

- A king is in check if any enemy piece attacks its square under the wrapped
  geometry above (including rank attacks from either direction).
- Pins work through the seam the same way.
- Checkmate: in check with no legal move. Stalemate: not in check, no legal
  move — the game is drawn.

## 5. Draws

- **Stalemate** (above).
- **Threefold repetition:** the same position (piece placement, side to move,
  castling rights, en passant square — FEN fields 1–4) occurs three times.
- **Fifty-move rule:** 100 consecutive half-moves without a pawn move or a
  capture.
- **Insufficient material:** K v K; K+B v K; K+N v K; or only kings and
  bishops where every bishop stands on the same colour. These are still dead
  positions on the cylinder: a lone minor piece can never cover both flight
  squares beside a king on rank 1/8 (they are the opposite colour to the
  king's square for a bishop; a knight never attacks squares adjacent to a
  square it attacks), and the a/h seam keeps square colours consistent.
- **Agreement:** via draw offers (handled by the game layer, not the engine).

## 6. Notation & FEN

- Positions are serialised as standard FEN. Since the board is still 8×8 with
  the usual pieces, no extension is needed.
- Moves are stored as `{from, to, promotion?}`; the engine re-derives
  castling/en passant flags on replay.
- Move records carry `isWraparound` (the path crossed the seam),
  `wraparoundType`, `wraparoundDistance` and `wraparoundPath` for UI and
  notation.

### Move notation (SAN)

- **Standard SAN, wrap-aware disambiguation.** A move is fully identified by
  its from and to squares (plus promotion): a rook reaching a square the short
  or the long way round ends in the same position, so no extra path notation
  is needed. Disambiguation (`Rah1` vs `Rch1`) is worked out against the
  *wrap* legal moves, so a rival that only reaches the square across the seam
  still counts. Order of preference: file, then rank, then full square.
- **Pawn captures** name the origin file even across the seam: `hxa6`.
- **Wrap marker (display only).** UIs may append `⟲` to moves whose path
  crosses the seam, before any `+`/`#` (`Ra1⟲+`). It carries no information
  needed to read the move, is never written to PGN, and parsers ignore it.
- **Parsing** accepts `+ # ! ?` suffixes, `e.p.`, `0-0`/`0-0-0`, the wrap
  marker and over-disambiguation (`Ng1f3`). A pawn move without `x` is a push,
  never a capture. Unreadable, illegal or ambiguous moves are rejected.

### PGN

- Exported PGN uses plain SAN movetext and the seven-tag roster plus
  `[Variant "Chess Unboxed"]`. Games that don't start from the standard
  position add `[SetUp "1"]` and `[FEN "…"]`.
- Import replays every move under the wrap rules. A missing Variant tag is
  read as Chess Unboxed; any other Variant is rejected. Comments, variations
  and NAGs are skipped. Input is capped at 100,000 characters.
- Implemented in `src/lib/wrapNotation.ts`.

## 7. Engine contract

- `src/lib/wrapBoard.ts` is a pure, dependency-free module: `parseFen`,
  `toFen`, `generateLegalMoves`, `applyMove`, `isSquareAttacked`, `perft`, and
  status helpers. No logging in hot paths.
- `WraparoundChessEngine` (wrap mode) holds a `WrapPosition` and a position
  history; it no longer uses chess.js for turn or FEN.
- Standard mode (`wraparoundMode = false`) still delegates to chess.js; it is
  used to check whether puzzles depend on the wrap.
