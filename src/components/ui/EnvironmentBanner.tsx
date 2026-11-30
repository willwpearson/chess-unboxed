import React from 'react';
import { getAppEnv, type AppEnv } from '@/lib/appEnv';

const LABELS: Partial<Record<AppEnv, { title: string; detail: string }>> = {
  staging: { title: 'Staging', detail: 'Test data only. It may be reset at any time.' },
  preview: { title: 'Preview deployment', detail: 'Not production.' },
};

/**
 * A slim strip at the top of every page on non-production deployments, so
 * nobody mistakes staging for the real site. Renders nothing in production
 * and locally.
 */
export function EnvironmentBanner({ env = getAppEnv() }: { env?: AppEnv }) {
  const label = LABELS[env];
  if (!label) return null;
  return (
    <div
      role="status"
      data-app-env={env}
      className="w-full bg-status-warning text-center text-xs font-medium text-white py-1 px-4"
    >
      <strong className="uppercase tracking-wide">{label.title}</strong> · {label.detail}
    </div>
  );
}
