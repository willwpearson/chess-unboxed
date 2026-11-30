import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createLogger } from '@/lib/logger';
import { getClientIp, rateLimit } from '@/lib/rateLimit';
import { getAuthUserId } from '@/lib/server/authUser';

// Receives browser errors from src/lib/clientErrors.ts and writes them to the
// server log. Unauthenticated (errors happen before login too), so the body
// is size-capped, schema-checked and rate-limited, and only ever logged.

const log = createLogger('client');

const MAX_BODY_BYTES = 10_000;
const RATE_LIMIT = { limit: 30, windowMs: 60_000 };

const reportSchema = z.object({
  message: z.string().min(1).max(1000),
  source: z.enum(['window', 'unhandledrejection', 'boundary', 'global-boundary']),
  stack: z.string().max(5000).optional(),
  digest: z.string().max(100).optional(),
  path: z.string().max(500).regex(/^\//, 'path must start with /').optional(),
});

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);
  const limited = rateLimit(`client-errors:${ip}`, RATE_LIMIT.limit, RATE_LIMIT.windowMs);
  if (!limited.allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many reports' },
      { status: 429, headers: { 'Retry-After': String(limited.retryAfterSeconds ?? 60) } },
    );
  }

  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    return NextResponse.json({ success: false, error: 'Report too large' }, { status: 413 });
  }

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = reportSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ success: false, error: 'Invalid report' }, { status: 400 });
  }

  log.error('Client error', {
    ...parsed.data,
    // Strip any query string a client may still have sent.
    path: parsed.data.path?.split('?')[0],
    userId: getAuthUserId(request) ?? undefined,
    userAgent: request.headers.get('user-agent')?.slice(0, 300) ?? undefined,
  });

  return new NextResponse(null, { status: 204 });
}
