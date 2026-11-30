import { describe, expect, it } from 'vitest';
import { WraparoundChessEngine } from './chessEngine';

describe('WraparoundChessEngine (standard mode)', () => {
  it('delegates legal-move generation to chess.js for the initial position', () => {
    const engine = new WraparoundChessEngine();
    expect(engine.getLegalMoves('b1').sort()).toEqual(['a3', 'c3'].sort());
    expect(engine.getLegalMoves('e2').sort()).toEqual(['e3', 'e4'].sort());
  });

  it('makes a legal move and switches turn', () => {
    const engine = new WraparoundChessEngine();
    expect(engine.turn()).toBe('white');
    const move = engine.makeMove('e2', 'e4');
    expect(move).not.toBeNull();
    expect(move!.san).toBe('e4');
    expect(engine.turn()).toBe('black');
    expect(engine.getPiece('e4')).toEqual({ type: 'pawn', color: 'white' });
    expect(engine.getPiece('e2')).toBeNull();
  });

  it('rejects an illegal move', () => {
    const engine = new WraparoundChessEngine();
    expect(engine.makeMove('e2', 'e5')).toBeNull();
    expect(engine.turn()).toBe('white');
  });

  it('reports no check/checkmate/draw in the initial position', () => {
    const engine = new WraparoundChessEngine();
    expect(engine.inCheck()).toBe(false);
    expect(engine.isCheckmate()).toBe(false);
    expect(engine.isDraw()).toBe(false);
    expect(engine.isGameOver()).toBe(false);
  });

  it("Fool's mate produces checkmate", () => {
    const engine = new WraparoundChessEngine();
    engine.makeMove('f2', 'f3');
    engine.makeMove('e7', 'e5');
    engine.makeMove('g2', 'g4');
    engine.makeMove('d8', 'h4');
    expect(engine.isCheckmate()).toBe(true);
    expect(engine.isGameOver()).toBe(true);
  });

  it('resets to the initial position', () => {
    const engine = new WraparoundChessEngine();
    engine.makeMove('e2', 'e4');
    engine.reset();
    expect(engine.getPiece('e2')).toEqual({ type: 'pawn', color: 'white' });
    expect(engine.turn()).toBe('white');
  });

  it('loads a FEN position', () => {
    const engine = new WraparoundChessEngine();
    const ok = engine.load('4k3/8/8/8/8/8/8/4K3 w - - 0 1');
    expect(ok).toBe(true);
    expect(engine.getPiece('e1')).toEqual({ type: 'king', color: 'white' });
    expect(engine.getPiece('e2')).toBeNull();
  });

  it('rejects an invalid FEN', () => {
    const engine = new WraparoundChessEngine();
    expect(engine.load('not-a-fen')).toBe(false);
  });

  it('reports chess.js draw rules', () => {
    const engine = new WraparoundChessEngine('4k3/8/8/8/8/8/8/2B1K3 w - - 0 1');
    expect(engine.isInsufficientMaterial()).toBe(true);
    expect(engine.getDrawReason()).toBe('insufficient-material');
  });
});

describe('WraparoundChessEngine (wraparound mode)', () => {
  const wrapEngine = (fen?: string) => new WraparoundChessEngine(fen, true);

  // Rook b4, black pawn d4. Rightward the rook stops at d4; leftward it runs
  // a4 h4 g4 f4 e4 and also reaches d4. Rooks slide either way round a rank.
  const ROOK_FEN = '4k3/8/8/8/1R1p4/8/8/4K3 w - - 0 1';

  it('slides a rook either way round the rank', () => {
    const moves = wrapEngine(ROOK_FEN).getLegalMoves('b4');
    expect(moves.filter((s) => s[1] === '4').sort()).toEqual(['a4', 'c4', 'd4', 'e4', 'f4', 'g4', 'h4']);
  });

  it('validates moves via isValidWraparoundMove', () => {
    const engine = wrapEngine(ROOK_FEN);
    expect(engine.isValidWraparoundMove('b4', 'f4')).toBe(true);
    expect(engine.isValidWraparoundMove('b4', 'c5')).toBe(false);
    expect(engine.isValidWraparoundMove('zz', 'c5')).toBe(false);
  });

  it('classifies a wrapped rook move and records its path', () => {
    const engine = wrapEngine(ROOK_FEN);
    const move = engine.makeMove('b4', 'f4');
    expect(move).not.toBeNull();
    expect(move!.isWraparound).toBe(true);
    expect(move!.wraparoundType).toBe('horizontal');
    expect(move!.wraparoundPath).toEqual(['b4', 'a4', 'h4', 'g4', 'f4']);
    expect(move!.wraparoundDistance).toBe(4);
    expect(engine.turn()).toBe('black');
  });

  it('does not classify a short, non-wrapping move as wraparound', () => {
    const move = wrapEngine(ROOK_FEN).makeMove('b4', 'c4');
    expect(move!.isWraparound).toBe(false);
  });

  it('lets a knight capture around the horizontal edge', () => {
    const engine = wrapEngine('4k3/8/8/6p1/N7/8/8/4K3 w - - 0 1');
    expect(engine.getLegalMoves('a4')).toContain('g5');
    const move = engine.makeMove('a4', 'g5');
    expect(move!.captured).toEqual({ type: 'pawn', color: 'black' });
    expect(move!.wraparoundType).toBe('knight');
  });

  it('does not allow vertical wraparound', () => {
    const engine = wrapEngine('4k3/8/8/8/8/8/8/R3K3 w - - 0 1');
    const moves = engine.getLegalMoves('a1');
    expect(moves).toContain('a8');
    expect(moves.filter((s) => s[0] === 'a')).toHaveLength(7); // a2..a8, never "below" a1
  });

  describe('real position tracking (FEN)', () => {
    it('fen() reflects the actual board, rights, en passant square and counters', () => {
      const engine = wrapEngine();
      engine.makeMove('e2', 'e4');
      expect(engine.fen()).toBe('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1');
      engine.makeMove('g8', 'f6');
      engine.makeMove('e1', 'e2');
      expect(engine.fen()).toBe('rnbqkb1r/pppppppp/5n2/8/4P3/8/PPPPKPPP/RNBQ1BNR b kq - 2 2');
    });

    it('round-trips load(fen) -> fen()', () => {
      const engine = wrapEngine();
      for (const fen of ['r3k2r/8/8/8/8/b7/8/R3K2R w KQkq - 0 1', '4k3/8/8/p6P/8/8/8/4K3 w - a6 0 2']) {
        expect(engine.load(fen)).toBe(true);
        expect(engine.fen()).toBe(fen);
        expect(wrapEngine(engine.fen()).fen()).toBe(fen);
      }
    });

    it('keeps the current position when load() gets a bad FEN', () => {
      const engine = wrapEngine(ROOK_FEN);
      expect(engine.load('4k3/8/8/8/8/8/8/8 w - - 0 1')).toBe(false); // no white king
      expect(engine.fen()).toBe(ROOK_FEN);
    });

    it('throws on a bad FEN in the constructor', () => {
      expect(() => wrapEngine('garbage')).toThrow();
    });

    it('reset() returns to the starting position', () => {
      const engine = wrapEngine(ROOK_FEN);
      engine.reset();
      expect(engine.fen()).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    });

    it('exposes castling rights and clocks through getGamePosition()', () => {
      const engine = wrapEngine('4k3/p7/8/7P/8/8/8/R3K3 b Q - 3 9');
      engine.makeMove('a7', 'a5');
      expect(engine.getGamePosition()).toMatchObject({
        turn: 'white',
        castling: { whiteKingside: false, whiteQueenside: true, blackKingside: false, blackQueenside: false },
        enPassantTarget: 'a6',
        halfmoveClock: 0,
        fullmoveNumber: 10,
      });
    });
  });

  // Regression: the old engine flipped the turn by playing a dummy move on a
  // chess.js board that never saw the wrap moves. In positions where chess.js
  // found no legal standard move it silently failed, so the same side moved
  // twice. Kh1 v Qf2 is stalemate in standard chess but Kh1-a1 is legal here.
  it('alternates turns even when standard chess would see no legal move ([BUG] double move)', () => {
    const engine = wrapEngine('3k4/8/8/8/8/8/5q2/7K w - - 0 1');
    expect(engine.makeMove('h1', 'a1')).not.toBeNull();
    expect(engine.turn()).toBe('black');
    expect(engine.makeMove('a1', 'b1')).toBeNull(); // white can't move again
    expect(engine.makeMove('d8', 'd7')).not.toBeNull();
    expect(engine.turn()).toBe('white');
  });

  it('refuses to move the side that is not on turn', () => {
    const engine = wrapEngine();
    expect(engine.makeMove('e7', 'e5')).toBeNull();
  });

  it('castles with makeMove and flags the move', () => {
    const engine = wrapEngine('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    const move = engine.makeMove('e1', 'g1');
    expect(move!.castling).toBe('kingside');
    expect(engine.getPiece('f1')).toEqual({ type: 'rook', color: 'white' });
    expect(engine.makeMove('e8', 'c8')!.castling).toBe('queenside');
    expect(engine.getPiece('d8')).toEqual({ type: 'rook', color: 'black' });
  });

  it('captures en passant across the seam and flags the move', () => {
    const engine = wrapEngine('4k3/p7/8/7P/8/8/8/4K3 b - - 0 1');
    engine.makeMove('a7', 'a5');
    const move = engine.makeMove('h5', 'a6');
    expect(move!.enPassant).toBe(true);
    expect(move!.isWraparound).toBe(true);
    expect(engine.getPiece('a5')).toBeNull();
  });

  describe('promotion', () => {
    const PROMO = '4k3/P7/8/8/8/8/8/4K3 w - - 0 1';

    it('defaults to a queen', () => {
      const engine = wrapEngine(PROMO);
      expect(engine.makeMove('a7', 'a8')!.promotion).toBe('queen');
      expect(engine.getPiece('a8')).toEqual({ type: 'queen', color: 'white' });
    });

    it('under-promotes on request', () => {
      const engine = wrapEngine(PROMO);
      engine.makeMove('a7', 'a8', 'knight');
      expect(engine.getPiece('a8')).toEqual({ type: 'knight', color: 'white' });
    });

    it('rejects promotion to a king', () => {
      expect(wrapEngine(PROMO).makeMove('a7', 'a8', 'king')).toBeNull();
    });

    it('ignores a promotion piece on a normal move', () => {
      const engine = wrapEngine(ROOK_FEN);
      expect(engine.makeMove('b4', 'c4', 'queen')!.promotion).toBeUndefined();
      expect(engine.getPiece('c4')).toEqual({ type: 'rook', color: 'white' });
    });
  });

  describe('game end', () => {
    it('reports checkmate across the seam', () => {
      const engine = wrapEngine('k7/pp5p/8/8/8/8/8/4R1K1 w - - 0 1');
      const move = engine.makeMove('e1', 'e8');
      expect(move!.isCheckmate).toBe(true);
      expect(engine.isCheckmate()).toBe(true);
      expect(engine.isGameOver()).toBe(true);
    });

    it('reports a wrap-only stalemate', () => {
      const engine = wrapEngine('3k4/8/8/8/8/2b5/5q2/7K w - - 0 1');
      expect(engine.isStalemate()).toBe(true);
      expect(engine.getDrawReason()).toBe('stalemate');
    });

    it('detects threefold repetition', () => {
      const engine = wrapEngine('4k3/8/8/8/8/8/8/R3K3 w - - 0 1');
      const shuffle = () => {
        engine.makeMove('a1', 'a2');
        engine.makeMove('e8', 'e7');
        engine.makeMove('a2', 'a1');
        engine.makeMove('e7', 'e8');
      };
      shuffle();
      expect(engine.isThreefoldRepetition()).toBe(false); // seen twice
      shuffle();
      expect(engine.isThreefoldRepetition()).toBe(true);
      expect(engine.getDrawReason()).toBe('threefold-repetition');
    });

    it('detects the fifty-move rule', () => {
      const engine = wrapEngine('4k3/8/8/8/8/8/8/R3K3 w - - 99 70');
      expect(engine.isFiftyMoveRule()).toBe(false);
      engine.makeMove('a1', 'a2');
      expect(engine.getDrawReason()).toBe('fifty-move-rule');
    });

    it('detects insufficient material', () => {
      const engine = wrapEngine('4k3/8/8/8/8/8/8/1N2K3 w - - 0 1');
      expect(engine.getDrawReason()).toBe('insufficient-material');
      expect(engine.isDraw()).toBe(true);
    });
  });

  it('lists every legal move for the side to move', () => {
    const moves = wrapEngine().allLegalMoves();
    expect(moves).toHaveLength(20);
    expect(moves).toContainEqual({ from: 'g1', to: 'h3', promotion: undefined });
  });

  it('records wrap-aware SAN on each move', () => {
    const engine = wrapEngine('4k3/8/8/8/8/7K/8/R1R5 w - - 0 1');
    // Ra1 reaches h1 through the wrap, so it needs disambiguating from Rc1.
    expect(engine.makeMove('a1', 'h1')?.san).toBe('Rah1');
    expect(wrapEngine().makeMove('g1', 'f3')?.san).toBe('Nf3');
    expect(wrapEngine('k7/pp5p/8/8/8/8/8/4R1K1 w - - 0 1').makeMove('e1', 'e8')?.san).toBe('Re8#');
  });

  it('carries the position across a mode switch', () => {
    const engine = wrapEngine(ROOK_FEN);
    engine.setWraparoundMode(false);
    expect(engine.getWraparoundMode()).toBe(false);
    expect(engine.getPiece('b4')).toEqual({ type: 'rook', color: 'white' });
    expect(engine.getLegalMoves('b4')).not.toContain('h4'); // chess.js: no wrap
    engine.setWraparoundMode(true);
    expect(engine.getLegalMoves('b4')).toContain('h4');
  });
});
