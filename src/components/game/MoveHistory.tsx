/**
 * Enhanced Move History Component
 * Displays comprehensive chess move history with proper algebraic notation,
 * Chess Unboxed wraparound support, and advanced features
 */
'use client';

import React, { useState, useMemo } from 'react';
import { 
  ChessMove, 
  GamePosition
} from '@/types/game';
import { Badge } from '@/components/ui/Badge';
import { IconButton } from '@/components/ui/IconButton';
import {
  ScrollText, 
  Download
} from 'lucide-react';
import { formatMoveWithAnnotations } from '@/lib/moveNotation';
import { generatePgn, replayMoves, type PgnInfo } from '@/lib/wrapNotation';
import { STARTING_FEN } from '@/lib/wrapBoard';
import { WraparoundChessEngine } from '@/lib/chessEngine';

interface MoveHistoryProps {
  moves: ChessMove[];
  currentMoveIndex?: number;
  onMoveClick?: (moveIndex: number) => void;
  gamePosition?: GamePosition;
  isWraparoundMode?: boolean;
  /** Position the moves start from (wrap mode). Defaults to the standard start. */
  startFen?: string;
  engine?: WraparoundChessEngine;
  /** Tag values for PGN export; the Export button only shows when given (wrap mode). */
  gameInfo?: Omit<PgnInfo, 'startFen'>;
  showEvaluations?: boolean;
  showTimings?: boolean;
  showWraparoundInfo?: boolean;
}

export function MoveHistory({ 
  moves, 
  currentMoveIndex, 
  onMoveClick,
  gamePosition,
  isWraparoundMode = false,
  startFen = STARTING_FEN,
  engine,
  gameInfo,
}: MoveHistoryProps) {
  // Search/filter UI isn't built yet; these stay fixed until it is.
  const [searchTerm] = useState('');
  const [filterType] = useState<'all' | 'captures' | 'checks' | 'wraparound'>('all');

  // Wrap SAN comes from replaying the game, so disambiguation sees the real
  // position. Null if the moves don't replay (e.g. a stale client copy).
  const wrapSans = useMemo(() => {
    if (!isWraparoundMode) return null;
    try {
      return replayMoves(moves, startFen).sans;
    } catch {
      return null;
    }
  }, [moves, startFen, isWraparoundMode]);

  // Format moves with enhanced notation
  const formattedMoves = useMemo(() => {
    return moves.map((move, index) => {
      const context = {
        position: gamePosition || {} as GamePosition,
        moves,
        moveIndex: index,
        isWraparoundMode,
        engine
      };
      const formatted = formatMoveWithAnnotations(move, context);
      const notation = wrapSans?.[index] ?? move.san ?? formatted.notation;

      return {
        ...move,
        ...formatted,
        notation,
        index
      };
    });
  }, [moves, gamePosition, isWraparoundMode, engine, wrapSans]);

  // Filter moves based on search and filter criteria
  const filteredMoves = useMemo(() => {
    return formattedMoves.filter(move => {
      // Search filter
      if (searchTerm) {
        const searchLower = searchTerm.toLowerCase();
        const matchesNotation = move.notation.toLowerCase().includes(searchLower);
        const matchesPiece = move.piece.type.toLowerCase().includes(searchLower);
        const matchesSquare = move.from.includes(searchLower) || move.to.includes(searchLower);
        
        if (!matchesNotation && !matchesPiece && !matchesSquare) {
          return false;
        }
      }

      // Type filter
      switch (filterType) {
        case 'captures':
          return !!move.captured;
        case 'checks':
          return move.isCheck || move.isCheckmate;
        case 'wraparound':
          return move.isWraparound;
        default:
          return true;
      }
    });
  }, [formattedMoves, searchTerm, filterType]);

  const canExport = !!gameInfo && wrapSans !== null;

  const handleExportPGN = () => {
    if (!gameInfo || !canExport) return;

    const pgn = generatePgn(moves, { ...gameInfo, startFen });
    const blob = new Blob([pgn], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chess-game-${Date.now()}.pgn`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (moves.length === 0) {
    return (
      <div className="w-full bg-surface-raised rounded-xl shadow-sm border border-border-subtle">
        <div className="p-3 border-b border-border-subtle">
          <h3 className="text-sm font-semibold text-fg">Move History</h3>
        </div>
        <div className="p-4">
          <div className="text-center py-6 text-fg-muted">
            <ScrollText size={32} className="mx-auto mb-3 opacity-30" />
            <p className="text-sm">No moves yet</p>
            <p className="text-xs text-fg-muted">Moves will appear here as the game progresses</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full bg-surface-raised rounded-xl shadow-sm border border-border-subtle">
      {/* Header */}
      <div className="p-3 border-b border-border-subtle">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <h3 className="text-sm font-semibold text-fg flex items-center gap-1">
              Moves
              {isWraparoundMode && (
                <Badge variant="info" size="sm">
                  Unboxed
                </Badge>
              )}
            </h3>
            <span className="text-xs text-fg-muted">
              {moves.length}
            </span>
          </div>

          {/* Compact controls */}
          <div className="flex items-center space-x-1">
            {canExport && (
              <IconButton variant="ghost" size="sm" aria-label="Export PGN" onClick={handleExportPGN} title="Export PGN">
                <Download size={14} />
              </IconButton>
            )}
          </div>
        </div>
      </div>

      {/* Move List */}
      <div className="p-2">
        <div className="max-h-48 sm:max-h-64 lg:max-h-80 overflow-y-auto">
          {filteredMoves.length === 0 ? (
            <div className="text-center py-4 text-fg-muted">
              <p className="text-xs">No moves match your filters</p>
            </div>
          ) : (
            <div className="space-y-0.5">
              {/* Group moves by pairs (white, black) */}
              {Array.from({ length: Math.ceil(filteredMoves.length / 2) }, (_, pairIndex) => {
                const whiteMove = filteredMoves.find(m => m.index === pairIndex * 2);
                const blackMove = filteredMoves.find(m => m.index === pairIndex * 2 + 1);

                return (
                  <div key={pairIndex} className="flex items-center space-x-1 text-xs">
                    {/* Move number */}
                    <span className="text-fg-muted font-mono w-6 text-right">
                      {pairIndex + 1}.
                    </span>

                    {/* White move */}
                    <div
                      className={`flex-1 p-1.5 rounded cursor-pointer transition-colors ${
                        whiteMove && currentMoveIndex === whiteMove.index
                          ? 'bg-accent-primary/10 text-accent-primary'
                          : 'hover:bg-surface-hover'
                      }`}
                      onClick={() => whiteMove && onMoveClick?.(whiteMove.index)}
                    >
                      {whiteMove ? (
                        <div className="flex items-center space-x-1">
                          <span className="font-mono font-medium">{whiteMove.notation}</span>
                          {whiteMove.captured && <span className="text-status-danger">×</span>}
                          {whiteMove.isCheck && <span className="text-status-warning">+</span>}
                          {whiteMove.isCheckmate && <span className="text-status-danger">#</span>}
                          {whiteMove.isWraparound && <span className="text-accent-secondary">↺</span>}
                        </div>
                      ) : (
                        <span className="text-fg-muted/50">—</span>
                      )}
                    </div>

                    {/* Black move */}
                    <div
                      className={`flex-1 p-1.5 rounded cursor-pointer transition-colors ${
                        blackMove && currentMoveIndex === blackMove.index
                          ? 'bg-accent-primary/10 text-accent-primary'
                          : 'hover:bg-surface-hover'
                      }`}
                      onClick={() => blackMove && onMoveClick?.(blackMove.index)}
                    >
                      {blackMove ? (
                        <div className="flex items-center space-x-1">
                          <span className="font-mono font-medium">{blackMove.notation}</span>
                          {blackMove.captured && <span className="text-status-danger">×</span>}
                          {blackMove.isCheck && <span className="text-status-warning">+</span>}
                          {blackMove.isCheckmate && <span className="text-status-danger">#</span>}
                          {blackMove.isWraparound && <span className="text-accent-secondary">↺</span>}
                        </div>
                      ) : (
                        <span className="text-fg-muted/50">—</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
