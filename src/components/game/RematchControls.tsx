'use client';

import React from 'react';
import { Button } from '@/components/ui/Button';
import type { RematchStatus } from '@/lib/gameOffers';

export interface RematchControlsProps {
  status: RematchStatus;
  onOffer: () => void;
  onAccept: () => void;
  onDecline: () => void;
}

// Post-game rematch handshake. Shown in the game-over modal and, once that's
// closed, under the board, so an incoming offer is never missed.
export function RematchControls({ status, onOffer, onAccept, onDecline }: RematchControlsProps) {
  switch (status) {
    case 'incoming':
      return (
        <div className="flex flex-col items-center gap-2" role="status">
          <p className="text-sm text-fg">Your opponent wants a rematch.</p>
          <div className="flex gap-2">
            <Button size="sm" variant="primary" onClick={onAccept}>
              Accept
            </Button>
            <Button size="sm" variant="outline" onClick={onDecline}>
              Decline
            </Button>
          </div>
        </div>
      );
    case 'offered':
      return (
        <p className="text-sm text-fg-secondary" role="status">
          Rematch offered. Waiting for your opponent…
        </p>
      );
    case 'starting':
      return (
        <p className="text-sm text-fg-secondary" role="status">
          Starting rematch…
        </p>
      );
    case 'declined':
      return (
        <div className="flex flex-col items-center gap-2" role="status">
          <p className="text-sm text-fg-secondary">Your opponent declined the rematch.</p>
          <Button size="sm" variant="outline" onClick={onOffer}>
            Ask again
          </Button>
        </div>
      );
    case 'available':
    default:
      return (
        <Button size="sm" variant="outline" onClick={onOffer}>
          Rematch
        </Button>
      );
  }
}
