'use client';

import React from 'react';
import { Badge } from './Badge';

interface RatingDeltaProps {
  delta: number;
  size?: 'sm' | 'md';
  /** Render a neutral "±0" badge for a zero change instead of nothing. */
  showZero?: boolean;
  className?: string;
}

// Colour-coded "+14" / "-9" badge for a rating change. Used on its own (game
// over) and inside RatingBadge (rating next to its latest change).
export function RatingDelta({ delta, size = 'sm', showZero = false, className }: RatingDeltaProps) {
  if (delta === 0) {
    return showZero ? (
      <Badge variant="default" size={size} className={className}>
        ±0
      </Badge>
    ) : null;
  }

  return (
    <Badge variant={delta > 0 ? 'success' : 'danger'} size={size} className={className}>
      {delta > 0 ? '+' : ''}
      {delta}
    </Badge>
  );
}
