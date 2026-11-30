# chess.optim.boo

Multiplayer chess web app: Next.js App Router, TypeScript, Tailwind, Drizzle ORM + Postgres (Supabase), Zustand, react-query. See `.claude/agents/frontend-nextjs-expert.md` for the frontend-specialist agent; this file is the repo-wide baseline that applies regardless of which agent is active.

Single Next.js app (monorepo — UI and API routes together), hosted on Vercel. Auth is the app's own JWT-cookie system and is deliberately **not** shared with any other optim.boo service. Roadmap lives in Notion (Chess Unboxed → Epics / Stories); `docs/MULTIPLAYER_PROGRESS.md` records durable technical decisions.

## Game rules (Chess Unboxed)

- The authoritative rules are in `docs/WRAP_RULES.md`; the engine must match it. Change the spec and the engine together.
- The board wraps **left↔right only** (files a and h are adjacent). Ranks never wrap — this is intentional, not a missing feature.
- Rooks and queens slide along a rank either way round (short or long way across the edge), stopping before their own square.
- The rules core is `src/lib/wrapBoard.ts` (pure, no logging; owns board, turn, castling, en passant, clocks). `WraparoundChessEngine` (`src/lib/chessEngine.ts`) wraps it; its standard mode delegates to chess.js and is only used to test whether a puzzle depends on the wrap.
- Games are still reconstructed by replaying `games.moves` (`src/lib/server/gameSession.ts`) so threefold repetition has the full history.
- `wrapBoard.test.ts` holds hand-verified move counts and frozen perft snapshots. A perft change means move generation changed — explain it, don't just update the number.

## Priorities

These apply to every change, not just ones that look "frontend" or "security-sensitive":

1. **Reusability** — before writing a new component, hook, or utility, check `src/components/ui`, `src/hooks`, and `src/lib` for something that already does it or could be generalized to. Prefer composition and shared hooks over copy-pasted logic. New shared UI goes in `src/components/ui`; feature-specific components stay in their feature folder (`src/components/game`, `src/components/auth`, etc.) unless used in 2+ features, at which point promote it.
2. **Security** — this app handles auth (JWT/bcrypt) and real-time multiplayer game state, so:
   - Validate and sanitize all external input (API routes, form submissions, websocket/game messages) — use `zod` schemas already in use elsewhere in the repo rather than ad hoc checks.
   - Never trust client-submitted game state for move legality, ELO, or match results — validate authoritatively server-side (`WraparoundChessEngine` via `src/lib/server`).
   - Keep secrets in environment variables (`.env.local`, never committed); check `.env.example` when adding a new required variable.
   - Auth/session logic changes should be treated as high-risk: re-check token handling, password hashing, and authorization checks on every route touched.
   - **Logging:** use `createLogger(scope)` from `src/lib/logger.ts`, never `console.*` (ESLint `no-console` errors outside tests and `scripts/`). Pass errors as `{ err }`; the logger redacts secret-looking keys, but still don't log request headers, tokens or full request bodies. Game-route errors should include `gameLogContext(game)` (`src/lib/server/gameLogContext.ts`) so the bug can be replayed. Unhandled server errors are logged by `src/instrumentation.ts`; browser errors reach the server log via `/api/client-errors`.
3. **Testing** — Vitest + Testing Library (jsdom) is configured (`vitest.config.mts`, `vitest.setup.ts`). Run `npm run test:run` (or `npm run test:coverage`). Tests live next to the module as `*.test.ts(x)`; API route tests mock Supabase with `src/lib/supabase.test-utils.ts`. There is no e2e runner (Playwright) yet.
4. **CI** — `.github/workflows/ci.yml` runs `npm run lint` (ESLint CLI, legacy `.eslintrc.json`), `npm run type-check`, `npm run test:run` and `npm run build` (with placeholder env vars) on every push to main and every PR. Keep them all green; lint warnings (`no-explicit-any`) are allowed, errors are not.

## Branch & story workflow

- **One Notion story = one branch = one PR.** Don't bundle several stories into one branch; if a session covers several stories, make a branch (and PR) per story.
- **Branch names:** `<type>/<short-story-name>`, lowercase kebab-case, a few words that identify the story (not the full title). Types follow the conventional-commit set:
  - `feat` — new behaviour or feature
  - `fix` — bug fix (including `[BUG]` stories)
  - `refactor` — restructuring with no behaviour change
  - `test` — tests only
  - `docs` — documentation only
  - `ci` — CI/CD and workflow config
  - `chore` — tooling, dependencies, housekeeping
  - `perf` — performance

  Examples: `feat/dev-position-loader`, `fix/double-move-turn`, `ci/github-actions`, `docs/wrap-rules-spec`.
- **Commits** use the same type prefix (`feat(engine): …`, `fix: …`).
- **`main` is protected:** changes land only via PR with the CI check passing. Never push to `main` directly. Branch from an up-to-date `main`.
- **Notion status:** set the story to *In progress* when its branch is created, and to *Done* only after the PR is merged (not when it's opened).
- **Staging:** `staging` is a disposable branch deployed to Vercel Preview with its own Supabase project. Push a branch there with `git push --force-with-lease origin <branch>:staging` to test it; never merge from it. Migrations run on staging first. See `docs/STAGING.md`.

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
