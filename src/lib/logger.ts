/**
 * Structured logging for server and browser. No external service: on the
 * server each entry is one JSON line on stdout/stderr (searchable in the
 * Vercel logs); in the browser it's a readable console line. Client errors
 * reach the server log via src/lib/clientErrors.ts.
 *
 * Usage:
 *   const log = createLogger('api/games/move');
 *   log.error('Failed to persist move', { err, gameId });
 *   const gameLog = log.child({ gameId });
 *
 * Context values are redacted when their key looks secret (passwords,
 * tokens, cookies, …) and truncated when large, so it's safe to pass request
 * bodies or rows without hand-picking fields. Still prefer passing only what
 * you need.
 *
 * Level: LOG_LEVEL (server) / NEXT_PUBLIC_LOG_LEVEL (browser), else `info`
 * in production and `debug` elsewhere.
 */

/* eslint-disable no-console -- this module is the one place that writes to the console */

import { getAppEnv } from './appEnv';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogContext = Record<string, unknown>;

export interface LogEntry {
  ts: string;
  level: LogLevel;
  scope: string;
  msg: string;
  context: LogContext;
}

export interface Logger {
  debug(msg: string, context?: LogContext): void;
  info(msg: string, context?: LogContext): void;
  warn(msg: string, context?: LogContext): void;
  error(msg: string, context?: LogContext): void;
  /** A logger that adds `context` to every entry. */
  child(context: LogContext): Logger;
}

const LEVELS: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const SENSITIVE_KEY = /pass(word)?|secret|token|authorization|cookie|jwt|api[-_]?key|hash|credential|reset[-_]?(url|link)/i;
const MAX_STRING = 2000;
const MAX_ARRAY = 100;
const MAX_DEPTH = 5;

const isLevel = (v: unknown): v is LogLevel => typeof v === 'string' && v in LEVELS;

export function minLevel(): LogLevel {
  const configured = typeof window === 'undefined' ? process.env.LOG_LEVEL : process.env.NEXT_PUBLIC_LOG_LEVEL;
  if (isLevel(configured)) return configured;
  return process.env.NODE_ENV === 'production' ? 'info' : 'debug';
}

/** Plain-object view of an Error (or Error-like value such as a Supabase error). */
export function serializeError(err: unknown): Record<string, unknown> {
  if (err instanceof Error) {
    const out: Record<string, unknown> = { name: err.name, message: err.message };
    if (err.stack) out.stack = err.stack;
    const fields = err as unknown as Record<string, unknown>;
    for (const key of ['code', 'digest', 'details', 'hint'] as const) {
      if (fields[key] !== undefined) out[key] = fields[key];
    }
    if (fields.cause !== undefined) out.cause = serializeError(fields.cause);
    return out;
  }
  if (err && typeof err === 'object') return { ...(err as Record<string, unknown>) };
  return { message: String(err) };
}

/** Deep copy with secrets redacted and size capped. Never throws. */
export function sanitize(value: unknown, key = '', depth = 0, seen = new WeakSet<object>()): unknown {
  if (key && SENSITIVE_KEY.test(key)) return '[redacted]';
  if (value instanceof Error) return sanitize(serializeError(value), '', depth, seen);
  if (typeof value === 'string') {
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…[+${value.length - MAX_STRING} chars]` : value;
  }
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Date) return value.toISOString();
  if (seen.has(value)) return '[circular]';
  if (depth >= MAX_DEPTH) return '[truncated]';
  seen.add(value);

  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_ARRAY).map((v) => sanitize(v, '', depth + 1, seen));
    if (value.length > MAX_ARRAY) items.push(`…[+${value.length - MAX_ARRAY} items]`);
    return items;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    const clean = sanitize(v, k, depth + 1, seen);
    if (clean !== undefined) out[k] = clean;
  }
  return out;
}

export type LogSink = (entry: LogEntry) => void;

const CONSOLE_METHOD: Record<LogLevel, 'debug' | 'info' | 'warn' | 'error'> = {
  debug: 'debug', info: 'info', warn: 'warn', error: 'error',
};

export const consoleSink: LogSink = (entry) => {
  const method = CONSOLE_METHOD[entry.level];
  if (typeof window === 'undefined') {
    // One JSON line per entry so hosted log search can filter on fields
    // (env tells staging and preview lines apart from production).
    const head = { ts: entry.ts, level: entry.level, env: getAppEnv(), scope: entry.scope, msg: entry.msg };
    let line: string;
    try {
      line = JSON.stringify({ ...head, ...entry.context });
    } catch {
      line = JSON.stringify(head);
    }
    console[method](line);
  } else if (Object.keys(entry.context).length > 0) {
    console[method](`[${entry.scope}] ${entry.msg}`, entry.context);
  } else {
    console[method](`[${entry.scope}] ${entry.msg}`);
  }
};

let sink: LogSink = consoleSink;

/** Replace where entries go (tests). Returns a function that restores the previous sink. */
export function setLogSink(next: LogSink): () => void {
  const previous = sink;
  sink = next;
  return () => {
    sink = previous;
  };
}

export function createLogger(scope: string, baseContext: LogContext = {}): Logger {
  const write = (level: LogLevel, msg: string, context?: LogContext) => {
    if (LEVELS[level] < LEVELS[minLevel()]) return;
    try {
      const merged = { ...baseContext, ...context };
      sink({
        ts: new Date().toISOString(),
        level,
        scope,
        msg,
        context: sanitize(merged) as LogContext,
      });
    } catch {
      // Logging must never take the app down.
    }
  };
  return {
    debug: (msg, context) => write('debug', msg, context),
    info: (msg, context) => write('info', msg, context),
    warn: (msg, context) => write('warn', msg, context),
    error: (msg, context) => write('error', msg, context),
    child: (context) => createLogger(scope, { ...baseContext, ...context }),
  };
}
