import React from 'react';
import type { Presence } from '@/lib/friends';

const STYLE: Record<Presence, { className: string; label: string }> = {
  online: { className: 'bg-status-success', label: 'Online' },
  in_game: { className: 'bg-accent-primary', label: 'In a game' },
  offline: { className: 'bg-fg-muted', label: 'Offline' },
};

export function presenceLabel(presence: Presence): string {
  return STYLE[presence].label;
}

export function PresenceDot({ presence }: { presence: Presence }) {
  const { className, label } = STYLE[presence];
  return <span className={`inline-block w-2.5 h-2.5 rounded-full ${className}`} title={label} aria-label={label} role="img" />;
}
