/**
 * Which deployment this is. Resolved once at build time in next.config.ts
 * (from Vercel's VERCEL_ENV and VERCEL_GIT_COMMIT_REF) and inlined as
 * NEXT_PUBLIC_APP_ENV, so the same value is available on the server, in the
 * browser and in scripts (which can set NEXT_PUBLIC_APP_ENV themselves).
 *
 *   production  — Vercel production (branch main)
 *   staging     — Vercel preview of the `staging` branch (own Supabase project)
 *   preview     — any other Vercel preview deployment
 *   development — local
 */

export const APP_ENVS = ['production', 'staging', 'preview', 'development'] as const;
export type AppEnv = (typeof APP_ENVS)[number];

export const STAGING_BRANCH = 'staging';

const isAppEnv = (v: unknown): v is AppEnv => typeof v === 'string' && (APP_ENVS as readonly string[]).includes(v);

/** Build-time resolution from Vercel's system variables (or an explicit override). */
export function resolveAppEnv(env: Record<string, string | undefined>): AppEnv {
  if (isAppEnv(env.NEXT_PUBLIC_APP_ENV)) return env.NEXT_PUBLIC_APP_ENV;
  switch (env.VERCEL_ENV) {
    case 'production':
      return 'production';
    case 'preview':
      return env.VERCEL_GIT_COMMIT_REF === STAGING_BRANCH ? 'staging' : 'preview';
    default:
      return 'development';
  }
}

/** The current app environment. Must read process.env.NEXT_PUBLIC_APP_ENV literally so Next can inline it. */
export function getAppEnv(): AppEnv {
  const inlined = process.env.NEXT_PUBLIC_APP_ENV;
  if (isAppEnv(inlined)) return inlined;
  return resolveAppEnv({ VERCEL_ENV: process.env.VERCEL_ENV, VERCEL_GIT_COMMIT_REF: process.env.VERCEL_GIT_COMMIT_REF });
}
