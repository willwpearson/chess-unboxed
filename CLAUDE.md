# chess.optim.boo

Multiplayer chess web app: Next.js App Router, TypeScript, Tailwind, Drizzle ORM + Postgres (Supabase), Zustand, react-query. See `.claude/agents/frontend-nextjs-expert.md` for the frontend-specialist agent; this file is the repo-wide baseline that applies regardless of which agent is active.

Single Next.js app (monorepo — UI and API routes together), hosted on Vercel. Auth is the app's own JWT-cookie system and is deliberately **not** shared with any other optim.boo service. Roadmap lives in Notion (Chess Unboxed → Epics / Stories); `docs/MULTIPLAYER_PROGRESS.md` records durable technical decisions.

## Game rules (Chess Unboxed)

- The board wraps **left↔right only** (files a and h are adjacent). Ranks never wrap — this is intentional, not a missing feature.
- Rooks and queens may slide along a rank either way round (short way or long way across the edge) when that path is clear. The engine currently only allows the shorter path; that is a known gap, not the intended rule.
- Castling, en passant and draw rules other than stalemate are not yet implemented for the wrap board, and `WraparoundChessEngine.fen()` does not reflect the real board — games are reconstructed by replaying `games.moves` (`src/lib/server/gameSession.ts`).

## Priorities

These apply to every change, not just ones that look "frontend" or "security-sensitive":

1. **Reusability** — before writing a new component, hook, or utility, check `src/components/ui`, `src/hooks`, and `src/lib` for something that already does it or could be generalized to. Prefer composition and shared hooks over copy-pasted logic. New shared UI goes in `src/components/ui`; feature-specific components stay in their feature folder (`src/components/game`, `src/components/auth`, etc.) unless used in 2+ features, at which point promote it.
2. **Security** — this app handles auth (JWT/bcrypt) and real-time multiplayer game state, so:
   - Validate and sanitize all external input (API routes, form submissions, websocket/game messages) — use `zod` schemas already in use elsewhere in the repo rather than ad hoc checks.
   - Never trust client-submitted game state for move legality, ELO, or match results — validate authoritatively server-side (`WraparoundChessEngine` via `src/lib/server`).
   - Keep secrets in environment variables (`.env.local`, never committed); check `.env.example` when adding a new required variable.
   - Auth/session logic changes should be treated as high-risk: re-check token handling, password hashing, and authorization checks on every route touched.
3. **Testing** — Vitest + Testing Library (jsdom) is configured (`vitest.config.mts`, `vitest.setup.ts`). Run `npm run test:run` (or `npm run test:coverage`). Tests live next to the module as `*.test.ts(x)`; API route tests mock Supabase with `src/lib/supabase.test-utils.ts`. There is no e2e runner (Playwright) or CI pipeline yet.

## Testing rule

- **Every new component, hook, utility function, or API route you write or materially change must ship with corresponding unit tests in the same turn.** Do not defer this to a follow-up unless the user explicitly says to.
- Check for an existing test file alongside the module (`*.test.ts(x)` / `__tests__/`) before assuming none exists.
- Prioritize coverage for: game logic and move validation, auth/session handling, matchmaking/ELO calculations, and any reusable component in `src/components/ui` or `src/hooks`.
- If you add a new shared component or hook (per the reusability rule above), its test should exercise it generically enough to cover its actual reuse cases, not just the first call site.
- Run the test suite before reporting a task complete when tests exist for the area you touched.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
