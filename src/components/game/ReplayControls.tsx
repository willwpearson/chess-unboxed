'use client';

import React from 'react';
import { ChevronsLeft, ChevronLeft, ChevronRight, ChevronsRight, ArrowUpDown } from 'lucide-react';
import { IconButton } from '@/components/ui/IconButton';
import type { ReplayCursor } from '@/hooks/useReplayCursor';

export interface ReplayControlsProps {
  cursor: ReplayCursor;
  onFlip?: () => void;
}

export function ReplayControls({ cursor, onFlip }: ReplayControlsProps) {
  const { ply, total } = cursor;
  return (
    <div className="flex items-center justify-center gap-2">
      <IconButton aria-label="First move" onClick={cursor.first} disabled={ply === 0}>
        <ChevronsLeft size={20} />
      </IconButton>
      <IconButton aria-label="Previous move" onClick={cursor.prev} disabled={ply === 0}>
        <ChevronLeft size={20} />
      </IconButton>
      <span className="min-w-24 text-center text-sm text-fg-secondary tabular-nums" aria-live="polite">
        {ply === 0 ? 'Start' : `Move ${ply} / ${total}`}
      </span>
      <IconButton aria-label="Next move" onClick={cursor.next} disabled={ply === total}>
        <ChevronRight size={20} />
      </IconButton>
      <IconButton aria-label="Last move" onClick={cursor.last} disabled={ply === total}>
        <ChevronsRight size={20} />
      </IconButton>
      {onFlip && (
        <IconButton aria-label="Flip board" onClick={onFlip}>
          <ArrowUpDown size={18} />
        </IconButton>
      )}
    </div>
  );
}
