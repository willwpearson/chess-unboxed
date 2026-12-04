# Staging environment

Staging is a Vercel **Preview** deployment of the `staging` branch with its
own Supabase project, used to check a change against a real database and
real Realtime before it reaches production.

| Environment | Branch | Vercel environment | Supabase project | `NEXT_PUBLIC_APP_ENV` |
|---|---|---|---|---|
| Production | `main` | Production | production | `production` |
| Staging | `staging` | Preview (branch-scoped env vars) | **staging** | `staging` |
| Other previews | manual `vercel` CLI deploys only | Preview | none configured | `preview` |
| Local | — | — | your choice / dev mode | `development` |

Vercel only builds `main` and `staging` from Git (`git.deploymentEnabled` in
`vercel.json`). Pushes to other branches, including PR branches, don't deploy;
the GitHub Actions CI job (`npm run build`) is the build check for PRs. To
test a branch on Vercel, push it to `staging`.

`NEXT_PUBLIC_APP_ENV` is derived at build time from Vercel's `VERCEL_ENV` and
`VERCEL_GIT_COMMIT_REF` (`src/lib/appEnv.ts`, wired in `next.config.ts`).
Don't set it in Vercel. Staging and preview deployments show a banner at the
top of every page, and every server log line carries `"env":"staging"` (or
`"preview"` / `"production"`).

---

## One-time setup

### 1. Supabase staging project

1. Create a new project (e.g. `chess-unboxed-staging`), ideally in the same
   region as production.
2. Copy `.env.staging.example` to `.env.staging.local` (git-ignored) and fill
   it in from the **staging** project (Settings → API Keys, Settings → Database).
   Use the new API keys: the **publishable** key (`sb_publishable_…`) for
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and a **secret** key (`sb_secret_…`)
   for `SUPABASE_SECRET_KEY`. Not the legacy JWT `anon` / `service_role`
   keys, which Supabase retires in early 2027.
   Generate a new `JWT_SECRET` (`openssl rand -base64 48`). It must differ from
   production so a staging session can never be valid in production.
3. Apply the schema:

   ```sh
   npm run db:migrate:staging
   ```

4. Things the migrations don't cover. Mirror them from the production project:
   - **Realtime:** the game, lobby and quick-match pages subscribe to
     `postgres_changes` on `games`, `lobbies` and `matchmaking_queue`. In the
     SQL editor:

     ```sql
     alter publication supabase_realtime add table public.games, public.lobbies, public.matchmaking_queue;
     ```

     Then compare Database → Publications and Authentication → Policies (RLS)
     with production, since Realtime delivery to the browser client
     (publishable key, `anon` role) depends on them.
   - **Storage:** create a **public** bucket named `avatars` (avatar uploads).
5. Seed test data (dry run first, then for real):

   ```sh
   npm run db:seed-staging              # prints the target, writes nothing
   npm run db:seed-staging -- --confirm
   ```

   This creates `staging_alice`, `staging_bob` and `staging_carol` (password =
   `STAGING_SEED_PASSWORD`), a casual game in progress (Alice v Bob, includes a
   wrap move), a finished ranked blitz game (Carol mates Bob) with matching
   ratings, and all seed puzzles. The script refuses to run against the
   production project, in dev mode, or with a password under 12 characters
   (`src/lib/server/stagingSeed.ts`).

### 2. GitHub

Create the branch from `main`:

```sh
git push origin main:staging
```

CI (`.github/workflows/ci.yml`) also runs on pushes to `staging`. Leave the
branch **unprotected**: it gets force-pushed (see below).

### 3. Vercel

1. **Settings → Environment Variables:** add every variable from
   `.env.staging.example` **except** `NEXT_PUBLIC_APP_ENV` and
   `STAGING_SEED_PASSWORD`. Set the environment to **Preview** and choose
   **Select a custom Preview branch → `staging`**, so the staging values apply
   only to that branch and never to other previews.

   Moving an existing project off the legacy keys: add
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` (in
   Production too) **before** deploying code that reads them, since the app
   fails at startup without the publishable key. Remove
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` afterwards,
   then disable the legacy keys in Supabase (Settings → API Keys).
2. **Settings → Environment Variables:** make sure **Automatically expose
   System Environment Variables** is on (needed for `VERCEL_ENV` /
   `VERCEL_GIT_COMMIT_REF` at build time).
3. Optional: **Settings → Domains:** add e.g. `staging.chess.optim.boo` and
   assign it to the Git branch `staging`. Otherwise use the branch alias
   `<project>-git-staging-<team>.vercel.app`. Put whichever you use in
   `NEXT_PUBLIC_APP_URL`.
4. Optional: **Settings → Deployment Protection:** Vercel Authentication on
   previews keeps staging private to your Vercel team. Leave it on unless you
   need to share staging with someone outside the team.

Push something to `staging` and check the deployment shows the **Staging**
banner. That confirms the environment was detected.

---

## Day-to-day

### Put a change on staging

`staging` is a disposable pointer, not an integration branch: point it at
whatever you want to test. Never merge `staging` into anything and never open
a PR from it.

```sh
git push --force-with-lease origin feat/my-story:staging   # a PR branch
git push --force-with-lease origin main:staging            # reset to main
```

Vercel redeploys staging on every push.

### Schema changes

Migrations must be backward-compatible with the code currently deployed
(add first, remove in a later release), because production migrates before
its new code is live.

1. `npm run db:migrate:staging`, then push the branch to `staging` and test.
2. Before merging the PR: `npm run db:migrate` against production.
3. Merge.

### Promote to production

1. CI is green on the PR.
2. The branch is on staging and checked there:
   - The Staging banner shows.
   - Log in as a `staging_*` user.
   - Open the seeded in-progress game, make a move, and see it arrive in a second session (Realtime).
   - Play a bot game and a puzzle.
   - Exercise whatever the story changed.
   - Vercel logs have no new `"level":"error"` lines for `"env":"staging"`.
3. Production migrations applied (if any).
4. Merge the PR into `main`. Vercel deploys production.
5. Watch the production logs (`"env":"production"`, `"level":"error"`) for a
   few minutes, then mark the Notion story *Done*.

### Roll back

- **Code:** Vercel → Deployments → previous production deployment →
  **Instant Rollback**. Then revert the PR on `main`.
- **Database:** migrations are forward-only. Write a new migration that undoes
  the change, and apply it to staging first.

### Reset staging data

- Seeded rows only: `npm run db:seed-staging -- --confirm` (idempotent; resets
  the seeded users, games and ratings, leaves everything else).
- Everything: Supabase → Database → reset, then redo setup steps 1.3–1.5.
