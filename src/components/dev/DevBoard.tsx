'use client';

/**
 * Dev position loader: load any FEN or PGN and play both sides under the wrap
 * rules. Purely client-side — nothing is sent to the server, so positions
 * loaded here can never reach a real or rated game. Rendered only by
 * /dev/board, which 404s unless NEXT_PUBLIC_DEV_MODE=true.
 */

import React, { useMemo, useState } from 'react';
import { FlipVertical2, Link2, RotateCcw, Undo2 } from 'lucide-react';
import type { ChessMove, PieceColor, Square } from '@/types/game';
import { ChessBoard } from '@/components/game/ChessBoard';
import { MoveHistory } from '@/components/game/MoveHistory';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { WRAP_PRESETS } from '@/lib/wrapPresets';
import { squareName } from '@/lib/wrapBoard';
import {
  currentFen,
  currentPosition,
  historyMoves,
  initialState,
  legalTargets,
  playMove,
  reset,
  shareLink,
  stateFromFen,
  stateFromPgn,
  status,
  undo,
  type DevBoardState,
  type DevBoardStatus,
} from './devBoardState';

interface DevBoardProps {
  /** From ?fen=. Untrusted: validated here, and an invalid one falls back to the start. */
  initialFen?: string;
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : 'Could not load');

function describeStatus(s: DevBoardStatus, turn: PieceColor): string {
  const side = turn === 'white' ? 'White' : 'Black';
  switch (s.kind) {
    case 'checkmate':
      return `Checkmate — ${s.winner === 'white' ? 'White' : 'Black'} wins`;
    case 'draw':
      return `Draw (${s.reason.replace(/-/g, ' ')})`;
    default:
      return s.inCheck ? `${side} to move — in check` : `${side} to move`;
  }
}

function loadInitial(fen: string | undefined): { state: DevBoardState; error: string | null } {
  if (!fen) return { state: initialState(), error: null };
  try {
    return { state: stateFromFen(fen), error: null };
  } catch (err) {
    return { state: initialState(), error: `?fen= ignored: ${errorMessage(err)}` };
  }
}

export function DevBoard({ initialFen }: DevBoardProps) {
  const [initial] = useState(() => loadInitial(initialFen));
  const [state, setState] = useState<DevBoardState>(initial.state);
  const [fenInput, setFenInput] = useState(initial.state.startFen);
  const [pgnInput, setPgnInput] = useState('');
  const [error, setError] = useState<string | null>(initial.error);
  const [orientation, setOrientation] = useState<PieceColor>('white');
  const [presetId, setPresetId] = useState('');
  const [copied, setCopied] = useState<'fen' | 'link' | null>(null);

  const pos = currentPosition(state);
  const fen = currentFen(state);
  const gameStatus = status(state);
  const lastMove = state.moves[state.moves.length - 1];
  const moves = useMemo(() => historyMoves(state), [state]);
  const preset = WRAP_PRESETS.find((p) => p.id === presetId);

  const load = (next: () => DevBoardState) => {
    try {
      const loaded = next();
      setState(loaded);
      setFenInput(loaded.startFen);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const handlePreset = (id: string) => {
    setPresetId(id);
    const chosen = WRAP_PRESETS.find((p) => p.id === id);
    if (chosen) load(() => stateFromFen(chosen.fen));
  };

  const handleMove = (move: ChessMove) => {
    setState((s) => playMove(s, move.from, move.to, move.promotion));
  };

  const copy = async (text: string, what: 'fen' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      setError('Clipboard not available — copy the text by hand.');
    }
  };

  return (
    <div className="min-h-screen bg-surface-base">
      <div className="bg-surface-raised border-b border-border-subtle">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 min-h-16 py-2 flex items-center gap-2">
          <h1 className="text-lg font-semibold text-fg">Dev board</h1>
          <Badge variant="warning" size="sm">dev only</Badge>
          <Badge variant="info" size="sm">Unboxed</Badge>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col lg:flex-row gap-6">
        <div className="flex-1 flex flex-col items-center gap-4">
          <div className="w-full max-w-2xl">
            <ChessBoard
              fen={fen}
              gameVariant="unboxed"
              currentPlayer={pos.turn}
              isPlayerTurn
              onMove={handleMove}
              legalMoves={(square: Square) => legalTargets(state, square)}
              orientation={orientation}
              showActionButtons={false}
              showTurnIndicator={false}
            />
          </div>

          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setState(undo)} disabled={state.moves.length === 0}>
              <Undo2 size={14} className="mr-1" /> Undo
            </Button>
            <Button variant="outline" size="sm" onClick={() => setState(reset)} disabled={state.moves.length === 0}>
              <RotateCcw size={14} className="mr-1" /> Reset
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
            >
              <FlipVertical2 size={14} className="mr-1" /> Flip
            </Button>
          </div>
        </div>

        <div className="w-full lg:w-96 space-y-4">
          <Card>
            <CardHeader>
              <h2 className="text-sm font-semibold text-fg">Position</h2>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p data-testid="dev-status" className="font-medium text-fg">{describeStatus(gameStatus, pos.turn)}</p>
              {lastMove && (
                <p data-testid="dev-last-move" className="text-fg-muted">
                  Last move: <span className="font-mono">{state.sans[state.sans.length - 1]}</span>
                  {lastMove.wrapped && <Badge variant="info" size="sm" className="ml-2">wrapped</Badge>}
                  <br />
                  Path: <span className="font-mono">{lastMove.path.map(squareName).join(' → ')}</span>
                </p>
              )}
              <label className="block text-xs text-fg-muted" htmlFor="dev-current-fen">Current FEN</label>
              <input
                id="dev-current-fen"
                readOnly
                value={fen}
                className="w-full font-mono text-xs p-2 rounded border border-border-subtle bg-surface-base text-fg"
              />
              <div className="flex gap-2">
                <Button variant="ghost" size="sm" onClick={() => copy(fen, 'fen')}>
                  {copied === 'fen' ? 'Copied' : 'Copy FEN'}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => copy(new URL(shareLink(fen), window.location.origin).toString(), 'link')}
                >
                  <Link2 size={14} className="mr-1" /> {copied === 'link' ? 'Copied' : 'Copy link'}
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <h2 className="text-sm font-semibold text-fg">Load</h2>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div>
                <label className="block text-xs text-fg-muted mb-1" htmlFor="dev-preset">Preset</label>
                <select
                  id="dev-preset"
                  value={presetId}
                  onChange={(e) => handlePreset(e.target.value)}
                  className="w-full p-2 rounded border border-border-subtle bg-surface-base text-fg"
                >
                  <option value="">Choose a wrap edge case…</option>
                  {WRAP_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
                {preset && <p className="mt-1 text-xs text-fg-muted">{preset.hint}</p>}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setPresetId('');
                  load(() => stateFromFen(fenInput));
                }}
              >
                <label className="block text-xs text-fg-muted mb-1" htmlFor="dev-fen">FEN</label>
                <input
                  id="dev-fen"
                  value={fenInput}
                  onChange={(e) => setFenInput(e.target.value)}
                  spellCheck={false}
                  className="w-full font-mono text-xs p-2 rounded border border-border-subtle bg-surface-base text-fg"
                />
                <Button type="submit" size="sm" className="mt-2">Load FEN</Button>
              </form>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setPresetId('');
                  load(() => stateFromPgn(pgnInput));
                }}
              >
                <label className="block text-xs text-fg-muted mb-1" htmlFor="dev-pgn">PGN</label>
                <textarea
                  id="dev-pgn"
                  value={pgnInput}
                  onChange={(e) => setPgnInput(e.target.value)}
                  rows={4}
                  spellCheck={false}
                  placeholder={'[Variant "Chess Unboxed"]\n\n1. e4 e5 2. Nf3'}
                  className="w-full font-mono text-xs p-2 rounded border border-border-subtle bg-surface-base text-fg"
                />
                <Button type="submit" size="sm" className="mt-1">Load PGN</Button>
              </form>

              {error && (
                <p role="alert" className="text-xs text-status-danger">{error}</p>
              )}
            </CardContent>
          </Card>

          <MoveHistory
            moves={moves}
            isWraparoundMode
            startFen={state.startFen}
            gameInfo={{ white: 'Dev', black: 'Dev', event: 'Dev board' }}
          />
        </div>
      </div>
    </div>
  );
}
