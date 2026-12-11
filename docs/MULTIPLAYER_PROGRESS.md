# Chess Unboxed — Multiplayer Progress Log

## Goal

Add the multiplayer framework: secure signup/login (already existed, hardened here), private invite-code hosted lobbies, and ranked matchmaking with per-time-control ELO — scoped to the Unboxed (toroidal) variant only. Full plan: `.claude/plans` history / this doc's Key Decisions below. See `docs/CONTEXT.md` for the pre-existing bot-only architecture this builds on.

## Key Decisions (durable — don't re-derive)

- **Realtime transport**: Supabase Realtime (Postgres Changes for game/lobby row updates + Presence) — no Socket.IO, no custom broadcast-from-server calls needed for v1.
- **Migration tooling**: Drizzle, newly wired up (it was a dependency-in-name-only before — `drizzle-kit` scripts existed in `package.json` but no config/schema/migrations existed anywhere). Schema lives in `src/db/schema.ts`, migrations in `drizzle/`. `drizzle.config.ts` reads `DATABASE_URL` (Supabase Postgres connection string — see `.env.example`).
- **Rated games are matchmaking-only** — private lobbies cannot be marked rated in v1 (closes an easy rating-farming/collusion hole between two lobby participants).
- **Move reconstruction strategy: replay-from-move-list, confirmed mandatory (not just the safer option).** Verified `WraparoundChessEngine.fen()` (src/lib/chessEngine.ts) never reflects a wraparound move's board change at all — its internal `chess.js` instance is only touched by `advanceTurn()`, which flips the turn field of a copied FEN and nothing else. So for the whole `'unboxed'` variant, `fen()` always returns the *initial* position with only the turn byte updated, regardless of how many moves have been played. Confirmed live via HTTP smoke test: after two real pawn moves, `games.fen` still read the starting-position FEN. `src/lib/server/gameSession.ts`'s `loadGameManager()` reconstructs purely by replaying `games.moves` through `GameManager.makeMove()` from a fresh game; `games.fen` is written after each move but is a cosmetic/cached field only, never used for reconstruction. Verified via a standalone script that replay reproduces an identical board (including a wraparound pawn capture, e.g. a4xh5) to the live game.
  - **Update (2026-11-28):** the wrap engine now owns the real position (`src/lib/wrapBoard.ts`, rules in `docs/WRAP_RULES.md`), so `fen()` is accurate and `games.fen` is correct from the next move on. Replay stays the reconstruction path because threefold repetition needs the full position history and replay re-validates stored moves. Rule changes that affect old games: rooks/queens now slide either way round a rank (so checks can come from both sides), castling and en passant exist, and a pawn reaching the last rank without a promotion piece becomes a queen. A stored in-progress game whose moves are illegal under these rules will fail replay with `GameReplayError`.
- **Time control buckets**: bullet/blitz/rapid/classical. Matchmaking presets originally decided in Phase 3 (`src/lib/timeControls.ts`): Bullet 60s, Blitz 300s, Rapid 600s, Classical 1800s, all +0 increment — still each bucket's default/first preset, and still what the private-lobby UI's shortcuts source from (`getDefaultPreset`). **Phase 5** widened each bucket to hold a short list of presets (`TIME_CONTROL_PRESETS: Record<TimeControlBucket, TimeControlPreset[]>`, each with a stable `id` like `'blitz-180+2'`) — one alternate increment variant per bucket, to prove out multi-preset pairing without an open-ended matrix. Matchmaking pairing now matches on the exact preset (bucket + seconds + increment), not just the bucket; ELO rating scope is unchanged, still bucket-level only.
- **Matchmaking rating-range widening (Phase 5)**: `src/lib/matchmakingConfig.ts`'s `RATING_BAND_BASE` (100) and `RATING_BAND_WIDEN_PER_SEC` (5) — a ranked candidate's allowed rating gap from the joiner widens the longer *that candidate* has been waiting (`band = BASE + WIDEN_PER_SEC * secondsWaited`, checked in `src/app/api/matchmaking/join/route.ts`'s candidate loop). An out-of-band candidate is skipped (`continue`), not expired, so it stays available for a better-suited future joiner. Finally puts the previously write-only `ratingSnapshot` column to use. Verified live: a >100-point gap built via real decisive games rejects an immediate match but matches after enough real wait time passes for the band to cover it.
- **ELO**: K=40 while provisional (<10 games in that bucket), K=20 at rating ≥2000, K=32 otherwise; standard logistic expected-score formula; pure function in `src/lib/elo.ts` (Phase 3).
- **Ratings are per-`(user_id, time_control)`, not global** (Phase 3: `user_ratings` table) — the existing single `users.current_rating`/`peak_rating` columns predate this and are left alone/unused by the new system. Rows are created **lazily**, only inside `src/lib/server/applyGameResult.ts` when a ranked game between two players actually completes for that bucket — never eagerly at signup for either guests or registered users.
- **Ranked vs. casual matchmaking split** (Phase 3), mirroring Lichess/chess.com: one shared `matchmaking_queue` table and pairing algorithm (`src/app/api/matchmaking/join/route.ts`), differentiated only by `queueType`. `'ranked'` requires a non-guest account and updates ELO; `'casual'` is open to everyone including guests and never touches ratings. `games.mode` extended to `'bot' | 'private' | 'ranked' | 'casual'` accordingly. No background worker/cron exists in this codebase, so pairing is synchronous inside the join request via a two-sided extension of the Phase 2 lobby-join compare-and-swap pattern (claiming an existing waiting row, not just guarding your own insert).
- **`src/lib/jwt.ts`** is now the single source of truth for `JWT_SECRET` (fails fast at import time if unset outside dev mode) and token sign/verify — all auth routes must import from here, never read `process.env.JWT_SECRET` directly or use a hardcoded fallback.
- **`src/lib/rateLimit.ts`** is a single-process in-memory limiter — does not coordinate across multiple serverless instances. Acceptable for now; would need Redis/Upstash to fix properly, out of scope.
- **Abandonment detection (Phase 4): client heartbeat + lazy server-side check**, not a claim-button extension — same "no cron, check lazily on the next request" philosophy as matchmaking-queue/lobby TTL expiry, but driven by the client polling `POST /api/games/[gameId]/heartbeat` (`src/lib/abandonmentConfig.ts`: every 20s) rather than waiting for someone to click something. Works uniformly for timed and untimed games, unlike the pre-existing clock-only `claim-timeout`. A player is forfeited once their `<color>_last_seen_at` (new `games` columns) goes stale past 75s; the surviving player's own heartbeat call is what performs the CAS-guarded forfeit (`src/lib/server/abandonment.ts`), and `applyRankedResult` is invoked identically to any other decisive result.
- **`isWraparound` is only true when a move's raw file distance exceeds 4** (`src/lib/chessEngine.ts`'s `detectWraparoundCharacteristics`) — confirmed via investigation that the wraparound board only ever wraps the file axis, never the rank axis (every move-generation branch applies `% 8` to file only), so whether a move used the wrap path depends solely on file distance, independent of piece type. This replaced a previous hardcoded `true`. **Phase 5** applied the same file-axis-only logic to `wraparoundDistance` (was a mixed file/rank `Math.max`/`Math.min` formula, e.g. wrongly reporting `7` for the canonical `h1→a1` wrap move instead of the true `1`) and `wraparoundPath` (was hardcoded `[from, to]`; now traces real intermediate squares for sliding moves, `[from, to]` still correct as-is for knights since they jump).
- **Simultaneous-both-abandon sweep (Phase 5)**: `sweepAbandonedGamesForUser(userId)` (`src/lib/server/abandonment.ts`), wired into `GET /api/auth/me` — reuses `recordHeartbeatAndCheckAbandonment` unchanged, just calls it for *every* `in_progress` game the caller is party to (not just one game's own heartbeat route). Since `/me` fires on every authenticated page load, a player merely visiting the dashboard (or any page) now sweeps all of their own stale games, closing most of the "both players closed their tab" gap without any cron. New indexes `games_white_player_status_idx`/`games_black_player_status_idx` support the underlying `status='in_progress' AND (white_player_id=? OR black_player_id=?)` query. Verified live: two players both stop calling the game's own heartbeat entirely; the game still flips to `abandoned` purely from one of them calling `/me` after the threshold.
- **Global mutual-abandonment sweep (Phase 6)**: closes the remaining gap where *neither* player ever authenticates again — `sweepGloballyAbandonedGames()` (`src/lib/server/abandonment.ts`), also wired into `GET /api/auth/me` alongside (not replacing) the per-user sweep above, reaps a batch (`LIMIT 5`, no pagination — deliberately bounded since this runs on a hot path for every authenticated user, not just the two affected players; a larger backlog drains itself over a few more requests) of `in_progress` games where BOTH `white_last_seen_at`/`black_last_seen_at` are non-null and stale past `ABANDON_THRESHOLD_MS`. No surviving participant means no one to credit a win to, so these are forfeited with `winner_id: null` and scored as a rated draw — `applyRankedResult`'s existing scoring (`winnerId` matching neither player → 0.5/0.5) needed zero special-casing for this. New index `games_global_abandon_idx` on `(status, white_last_seen_at, black_last_seen_at)` supports the player-agnostic scan (the Phase 5 indexes are keyed on a specific player and don't help here). Fixed a related client bug in `src/store/gameStore.ts`'s `handleRemoteGameUpdate`: its `'abandoned'` branch assumed `winner_id` was always non-null and would silently fabricate a `black-wins` result for a `winner_id: null` row (`null === row.white_player_id` is `false`, falling through to `abandoningColor = 'white'`); now branches on `winner_id === null` first and calls a new `GameManager.forfeitByMutualAbandonment()` (`this.endGame('draw', 'abandoned')`, mirroring the existing colorless-draw shape of `offerDraw()`). Deliberately still no cron — see the narrowed Open Question below.

## Open Questions (unresolved — needs input before proceeding)

- [x] ~~Email provider for password reset, or defer the flow entirely...~~ **Closed by Phase 7** — Resend's free tier (3,000/month, 100/day), no paid provider. See Phase 7 session log below.
- [x] ~~Multi-preset time controls (Phase 5) currently offers exactly one alternate preset per bucket...~~ **Shipped in Phase 5** — see that phase's session log; this checkbox was left unchecked in error at the time.
- [x] ~~Residual, now much narrower version of the simultaneous-abandonment gap...~~ **Closed by Phase 6's `sweepGloballyAbandonedGames`** — a mutually-abandoned game is now reaped as long as *any* authenticated user (not just the two players) hits `GET /api/auth/me` after the threshold. The only remaining edge case: an app with literally zero authenticated traffic from anyone for an extended period. A real scheduled job (e.g. a GitHub Actions cron workflow hitting a new protected sweep endpoint every minute or two) would close that fully and is a strict improvement over relying on incidental traffic — deliberately deferred, since the app is hosted on Vercel's free Hobby tier (cron capped at 1 run/day there, too infrequent to matter) and there's no current traffic pattern that requires it. Revisit if/when moving to a paid tier or an external free scheduler becomes worthwhile.

## Phase Status

| Phase | Status | Notes |
| --- | --- | --- |
| 0 — Auth hardening + schema/tooling foundation | **done** | See Session Log below |
| 1 — Server-authoritative moves | **done** | See Session Log below |
| 2 — Private lobbies | **done** | See Session Log below |
| 3 — Ranked matchmaking + ELO | **done** | See Session Log below |
| 4 — Polish | **done** | See Session Log below |
| 5 — Matchmaking tuning, wraparound distance fix, abandonment sweep | **done** | See Session Log below |
| 6 — Global mutual-abandonment sweep | **done** | See Session Log below |
| 7 — Email-based password reset | **done** | See Session Log below |

## Session Log

### Session: 2026-12-11 — Flag a connected player who runs out of time (M2 bug)

Bug: nothing called `POST /api/games/[gameId]/claim-timeout`. A flag was only noticed when the flagged player tried to move, or by abandonment after 75s without a heartbeat, so a player who stayed on the page with their clock at zero never lost. The online game page also showed no clock at all.

Done:
- The store keeps the row's clock fields (`clock`, from the fetched row, every Realtime update and the move response, which now returns the new clock) and an estimate of server time (`ServerClockOffset`: the heartbeat's `timestamp`, keeping the shortest round trip).
- `useGameClock` ticks both clocks for `GameInfo` and, once the side to move is `LAG_CREDIT_CAP_MS + FLAG_CLAIM_MARGIN_MS` (500 + 250ms) past zero, calls the store's `claimTimeout`, repeating every 2s until the game ends or the clock re-syncs. Either player's client claims; the server decides. A claim is sent one at a time, and the game is re-read after every answer, so a refusal re-syncs the clock and a success ends the game without Realtime.
- A move refused with 409 (e.g. "Your time has expired") re-reads the game, so the flagged player sees the result too.
- Opening a game that already ended by resignation, timeout or abandonment now shows it finished (replaying the moves alone left it "active").

Decision (2026-12-11): **infer a timeout instead of adding an end-reason column.** A game that ends with no final move, while the loser was to move and their clock at `ended_at` is within `LAG_CREDIT_CAP_MS` of zero or below, shows as a timeout (`endedOnTime`); otherwise a resignation. A resignation in the last half second would show as a timeout, which is acceptable.

Not done: tenths of a second under 10s, and a low-time sound.

### Session: 2026-12-11 — Harden delete-account route

Done:
- `DELETE /api/users/delete-account` rewritten to current conventions: `getAuthUserId` (active session, no fallback secret), zod (`password`, `confirmText: 'DELETE'`), rate limited 5 per 15 minutes per user, `bcryptjs`, `supabaseAdmin`, no string-built filters. Guests (no password) are refused.
- The settings dialog never sent a body, so deletion always failed with "Password is required". It now asks for the password, describes what actually happens, and isn't shown to guests.
- Removed the now-unused native `bcrypt` and `@types/bcrypt` dependencies.

Decision (2026-12-11): **anonymise, don't delete.** `games` references players with no `ON DELETE` rule, and opponents should keep their history and replays. `anonymiseAccount` (`src/lib/server/accountDeletion.ts`):
1. Resigns every game in progress (guarded on status; ranked games get their rating update).
2. Cancels their matchmaking searches and waiting lobbies, and declines challenges sent to them.
3. Deletes sessions, reset/verification tokens, friendships, their chat messages, ratings and puzzle data, and their avatar files (best effort).
4. Last, wipes the user row: email, password, profile fields cleared; username becomes `deleted_<12 hex>` (freeing the real one); display name "Deleted player"; inactive and private, so it can never sign in.
Every step is safe to repeat, and the user row is changed last, so a failure leaves an account that can sign in and retry.

Not done:
- Opponents' game history and replays show the `deleted_…` username / "Deleted player" with no special styling.
- Guest accounts are never cleaned up (unchanged).

### Session: 2026-12-11 — Enforce session revocation

Done:
- Every auth token now names its `user_sessions` row (`sessionId` in the JWT). Login and guest sign-in create the session first and fail (500, no cookie) if it can't be saved.
- `getAuthUserId` / `getAuthSession` (`src/lib/server/authUser.ts`) are now **async** and only accept a token while its session is active, belongs to the user and hasn't expired. A failed lookup fails closed. Tokens from before this change have no session id and are refused, so everyone signs in again once.
- `readAuthToken` checks the signature only. It's used by logout (to find the session to revoke) and `/api/client-errors` (to tag logs), never for authorization.
- `src/lib/server/sessions.ts`: `createSession`, `isSessionActive`, `revokeSession`, `revokeUserSessions(userId, { except })`.
- Logout revokes **this device's** session only (it used to deactivate all of the user's sessions, while never checking any of them). Change-password revokes every other session and keeps the current one. Reset-password revokes all of them. `/me` uses the shared check instead of "does this user have any active session".
- `users/profile` and `users/preferences` had their own `jwt.verify` with hardcoded fallback secrets (`'fallback-secret-key'`, `'your-secret-key'`); both now use `getAuthUserId`.

Decisions:
- A positive session check is cached in-process for 5s (`SESSION_CHECK_CACHE_MS`) so heartbeats and chat polls don't each cost a query. Revoking through the same instance clears it at once; through another serverless instance a revoked session can keep working for up to 5s.
- Revoking other sessions after a password change is best-effort: the password has already changed, so a failure is logged rather than reported to the user.

Not done:
- `users/delete-account` still verifies the JWT itself (with a fallback secret and the anon client). That's the separate "Harden delete-account route" story, next.
- No "signed-in devices" list in settings; no cleanup of old inactive session rows.

### Session: 2026-12-11 — Basic lag compensation (M2)

Done:
- `src/lib/lagCompensation.ts`: `lagCreditMs(reportedRtt, elapsed)` = the reported round trip, capped at `LAG_CREDIT_CAP_MS` (500ms) and never more than the move took; `RttEstimator` keeps a rolling median of the last 5 round trips.
- The client (`gameStore`) times every heartbeat and move request, sends one heartbeat as soon as it joins a game so the first move has a sample, and sends `rttMs` with each move.
- `POST /api/games/[gameId]/move` credits `lagCreditMs(rttMs, elapsed)` before the flag check, so a move made in time but slowed by the network is accepted, and the credit carries into the stored clock.
- `POST /api/games/[gameId]/claim-timeout` only awards a flag once the clock is below `-LAG_CREDIT_CAP_MS`, so a claim can't beat a move the move route would still accept.
- Both routes read the clock through `readClock` (`src/lib/gameClock.ts`, moved from `src/lib/server/` so the client shares it) instead of two copies of the same arithmetic.

Decisions:
- **Capped, client-reported RTT** (decided 2026-12-04), not per-player lag tracking. The client's number is untrusted; the cap is the whole defence. A client that always reports 500ms gains at most 0.5s a move, and since the credit never exceeds the move's elapsed time, no clock ever goes up beyond its increment.
- Credit a full round trip, not half: the mover loses one leg hearing about the opponent's move and one sending their own.
- The heartbeat round trip includes a little server work, so the estimate runs slightly high; the cap bounds that too.

Not done:
- The ticking clock in the UI is still cosmetic and doesn't show the credit; the stored clocks are corrected on the next update.
- Nothing calls `claim-timeout` from the client yet (unchanged); flags fall through the move route or abandonment.

### Session: 2026-12-11 — In-game chat (M2)

Done:
- New `game_messages` table (migration `0014`): game, sender, body, timestamp; indexed on `(game_id, created_at)`, cascades with the game or the user.
- `GET/POST /api/games/[gameId]/chat` (players only via `loadGameForPlayer`; no chat in bot games). Messages are tidied and capped at 200 characters (`normalizeChatMessage` in `src/lib/gameChat.ts`), and sending is rate limited to 20 a minute per user. `GET ?after=<iso>` returns only newer messages; the first load also returns `opponentIsFriend`.
- `useGameChat` + `GameChat` panel under the move list. Chat starts **on with friends and off with everyone else**; the player can turn it on or mute it, and that choice is remembered per game in localStorage.

Decisions:
- **Polling, not Realtime.** The browser's Supabase client uses the publishable key, so putting `game_messages` in the Realtime publication would let anyone with a game id read its chat. The client polls every 3s while chat is on and the tab is visible; a muted chat doesn't poll at all.
- Muting is client-side: the opponent can still send, you just don't fetch or see it. Messages are stored server-side either way, which is what a later report/moderation feature would need.
- Opponents are shown as "Opponent" rather than by name; the names are already in the game header.

Not done:
- No unread badge or sound when chat is collapsed/muted, no report button or word filter.
- Chat stays available after the game ends (useful for "gg"); it isn't shown on the replay page.

### Session: 2026-12-11 — Fix: game history rejected some usernames

Done:
- `GET /api/users/profile/[username]/games` validated usernames against `^[a-zA-Z0-9_-]+$`, but signup (and guest creation) don't restrict characters, so a user like `john.doe` got a 400 and an empty "Recent Games". It now only bounds the length; the value is used solely in an `.eq()` filter, which is safe for any string. Regression test added.

### Session: 2026-12-11 — Friends list (M2)

Done:
- `friendships` table (migration 0013): one row per pair, enforced by a unique index on `(least(requester, addressee), greatest(...))`, so two people can't create rows both ways. `status` is `pending` → `accepted`. Declining, cancelling and unfriending delete the row. Rows cascade when a user is deleted.
- Routes:
  - `GET /api/friends` returns friends with presence, incoming and outgoing requests, and open challenges.
  - `POST /api/friends { username }` sends a request. If that player already asked you, it accepts theirs instead. Guests can't send or receive requests, `allow_friend_requests` is respected, and sending is limited to 30 per hour.
  - `POST /api/friends/[id]/accept` can only be used by the addressee.
  - `DELETE /api/friends/[id]` works for either side and also withdraws open challenges between the pair.
  - Friendship queries use one `.eq()` per direction, never an interpolated `.or()`.
- **Online status (decided: polling, not Realtime presence).**
  - `touchLastSeen` updates `users.last_seen` at most once a minute; it's a conditional `.lt()` update, so most calls write nothing. It runs from the game heartbeat and from the friends-list poll (every 30s while the tab is visible). `/me` and login already updated it.
  - A friend is "online" if seen in the last 2 minutes, and "in a game" if they also have an `in_progress` game. Users with `show_online_status = false` always read as offline.
- Challenge from the list:
  - It reuses private lobbies with a new `lobbies.invited_user_id`. `POST /api/lobbies` accepts `friendUsername` and requires an accepted friendship.
  - `/api/lobbies/join` rejects anyone but the invitee.
  - The invitee can decline through `/api/lobbies/[id]/cancel`, which sets the new `declined` status.
  - The waiting room names the friend and says when they declined or let it expire.
- UI:
  - `/friends` page (`FriendsPanel` + `useFriends`), with a Friends link in the header.
  - "Challenge" opens the private-lobby hub with `?friend=<username>`.
  - `inputClasses` moved to `src/components/ui`, since it's now shared by settings and friends.
- Added the first tests for the lobby routes and the heartbeat route.

Not done:
- No notification outside `/friends`: a challenge or request only appears once you open the friends page.
- The `friends` value of `profile_visibility` still isn't enforced anywhere. The public profile ignores visibility entirely, and game history only hides `private`.
- The public profile still shows an "online" dot from `last_seen` even when `show_online_status` is off.

### Session: 2026-12-11 — Fix: public profile leaked email

Done:
- `GET /api/users/profile/[username]` is unauthenticated but selected and returned `email`, so anyone who knew a username could read that account's address. It now selects only public columns; a regression test asserts `email`/`password_hash` are neither selected nor returned even if the row contains them.
- Audited the other `users` queries: every other route that returns `email` (`/me`, `/api/users/profile`, auth routes) only returns the caller's own account. `playerSummaries` selects `id, username, display_name` only.

### Session: 2026-12-11 — Profile game history & replay (M2)

Done:
- `GET /api/users/profile/[username]/games?before=<iso>` — a player's finished (`completed`/`abandoned`) games, newest first, 20 per page. Keyset pagination on `created_at` (fetch 21 rows; `nextCursor` = last row's `created_at`). Each entry is from the profile owner's point of view (colour, opponent, win/loss/draw/aborted, own rating change, move count) and never includes the move list. A `private` profile's history is shown only to its owner (`hidden: true` otherwise).
- `src/lib/server/playerSummaries.ts` — shared `{id, username, display_name}` lookup by id list; also used by `GET /api/games?id=` to return `players` for the replay header (a lookup failure just omits names).
- `/game/[id]/replay` — read-only replay of any game: opens on the final position, first/prev/next/last buttons plus ←/→/Home/End, flip board, clickable move list. Positions come from `buildGameReplay` (`src/lib/gameReplay.ts`) on top of `replayMoves`, so replay uses the same rules core as the server; a game whose moves no longer replay shows an explanation instead of a wrong board.
- `useReplayCursor` hook and `ReplayControls` component, reusable for the future analysis board.
- Profile pages show a `GameHistoryList` with "Load more"; each row links to its replay.
- `lt` added to devDb and `in`/`lt` to the Supabase test mock.

Not done:
- Replays are public by game id, like `/api/games?id=` already was — the history list respects `profile_visibility`, but a known game id is viewable regardless.
- No "Review game" link from the game-over modal yet; free-play analysis belongs to the separate "Game replay & analysis board" story.

### Session: 2026-12-11 — Change email (M2)

- `POST /api/users/change-email` takes `{ newEmail, currentPassword }`. It re-checks the password, is rate-limited to 5 per 15 minutes per account, and refuses the current address or one already in use. It then emails a confirmation link to the **new** address. The account email doesn't change until that link is opened.
- The link reuses `email_verification_tokens` and `/verify-email`. Migration `0012` adds two columns:
  - `purpose`: `verify` or `change_email`.
  - `email`: the address the link was sent to.
- Opening a change link:
  - Re-checks that no other account has taken the address. If one has, the link is refused without being used up.
  - Swaps the new address in as verified, since the link proves the inbox.
  - Cancels every other outstanding link for the user.
  - Emails the old address a notice with a password-reset link, so a hijack is visible.
- A plain `verify` link now only verifies while `users.email` still equals the address it was sent to. Without this, a stale verify link for an old address could vouch for a newer one. Rows issued before `0012` have a null `email` and are treated as invalid; the user can resend.
- `users.email` has no unique constraint. Uniqueness is checked by the app at request time and again at confirmation. Two accounts confirming the same address at the same instant could both succeed; that's acceptable at current scale, and a unique index is the fix if it ever matters.

### Session: 2026-12-04 — Email verification (M2)

- Registration emails a verification link, `/verify-email?token=…`. The `users.is_verified` column already existed. The tokens live in their own `email_verification_tokens` table (migration `0011`), which has the same shape as `password_reset_tokens`: only the SHA-256 is stored, the token is single use and it expires after 24 hours. A separate table means a verification token can never be replayed as a reset token. Token creation and hashing are shared in `src/lib/server/authTokens.ts`.
- The emailed link opens a page that POSTs the token (`/api/auth/verify-email`). Verification never happens on a GET, so mail scanners that prefetch links can't use up the token. The token is claimed with a conditional update (`used_at is null`), so it works once even if two requests race. No session is needed, because holding the token proves control of the inbox.
- If the email fails to send, registration still succeeds. Signed-in unverified accounts see a header banner with "Resend email" (`/api/auth/resend-verification`, rate-limited to 3 per hour per account).
- Ranked matchmaking requires `is_verified` (`/api/matchmaking/join`). Casual play doesn't. Existing accounts were not grandfathered in: they verify through the banner.
- `useAuth` state is per hook instance. A `window` event (`AUTH_CHANGED_EVENT`) makes every mounted copy refetch after the account changes, such as the header after verification.

### Session: 2026-12-04 — Draw decline & rematch (M2)

- Draw offers can now be declined (`POST /api/games/[id]/draw-decline`). The decline is a conditional update on `draw_offered_by`, so it can't clear an offer that changed in the meantime. The offerer's client infers "declined" when its own offer disappears while the game is still `in_progress`. No separate column is needed.
- Rematch is a handshake stored on the finished game: `rematch_offered_by` (who asked) and `rematch_game_id` (the game it became). Migration `0010` adds both as nullable FKs.
  - Routes: `rematch-offer`, `rematch-accept` and `rematch-decline`. Offering when the opponent has already offered accepts their offer.
  - `createRematch` (`src/lib/server/rematch.ts`) inserts the new game first, because `rematch_game_id` is an FK. It then links it with a conditional update: the offer must still be from the same player and no rematch can be linked yet. If that update loses a race or fails, the new game is deleted. Two accepts racing each other therefore produce exactly one rematch.
  - The rematch keeps the mode, variant and time control, swaps colours and starts fresh clocks. Bot games are excluded.
  - Both clients navigate to the new game when `rematch_game_id` arrives over realtime.
- Shared route preamble: `loadGameForPlayer` (`src/lib/server/playerGame.ts`) handles auth, loading the game, the player check and colour.

### Session: 2026-09-09 — Phase 7

Done:
- **Provider**: Resend, called directly via `fetch` to `https://api.resend.com/emails` (no SDK dependency) — free tier (3,000/month, 100/day) avoids adopting a paid provider, per explicit product direction. `src/lib/email.ts` (new) exports `sendPasswordResetEmail(to, resetUrl)`; resolves `RESEND_API_KEY`/`EMAIL_FROM` fail-fast outside dev mode (mirroring `src/lib/jwt.ts`'s `JWT_SECRET` handling), and in dev mode logs the link to the console instead of making a network call (mirroring `devDb`'s "no live calls" convention) — verified via `src/lib/email.test.ts`.
- `src/db/schema.ts` — new `password_reset_tokens` table (`userId` FK cascade, unique `tokenHash`, `expiresAt`, nullable `usedAt`), separate from `users` for the same reason `userSessions` is split out (supports multiple outstanding requests, single-use tracking via `usedAt`, cascade-delete). Migration `drizzle/0008_broad_chamber.sql` (not applied to any live DB — same standing caveat as every prior phase). `src/lib/devDb.ts` gained a `password_reset_tokens` table entry for consistency (auto-created either way).
- New routes: `POST /api/auth/forgot-password` (`src/app/api/auth/forgot-password/route.ts`) and `POST /api/auth/reset-password` (`src/app/api/auth/reset-password/route.ts`), following register/login's conventions (zod, `bcryptjs`, `src/lib/rateLimit.ts`, `supabaseAdmin`) rather than `change-password/route.ts`'s divergent local style (that file is untouched — flagged as pre-existing tech debt, out of scope here).
  - `forgot-password`: rate-limited per-IP (5/15min, real 429) and per-email (3/hr, silently folded into the generic response rather than surfaced as 429, since a distinguishable response would itself leak that an email is a targeted, valid account). Always returns `{success:true, data:{message:'If that email exists, a reset link was sent.'}}` regardless of whether the account exists, is a guest, or is inactive — excludes guest accounts (`is_guest`) entirely, since they have no real email on file. On a real match: generates a 256-bit random token, stores its SHA-256 hash (never the raw token) with a 30-minute expiry, emails a link containing the raw token. Email-send failures are logged and swallowed, never change the response.
  - `reset-password`: rate-limited per-IP (10/15min). Hashes the incoming token and looks it up; unknown/expired/already-used all collapse to the same generic 400 (no need to distinguish — simplifies the UI to one failure state, and there's no enumeration concern here since the token itself is the secret). On success: `bcryptjs` hash at cost 12 (matching register, not change-password's outlier), updates `users.password_hash`, marks the token `usedAt` (soft-state, not deleted — audit trail), and **deactivates all of that user's `user_sessions`** — new hardening behavior not present in login/change-password today, since a reset is very often triggered by a compromised account and old sessions/cookies shouldn't outlive it. Does not auto-login or set a cookie, forcing re-authentication.
- `src/lib/utils` unaffected; new base-URL env var `NEXT_PUBLIC_APP_URL` added (not a repurposed `NEXTAUTH_URL`, which is vestigial — NextAuth was never actually wired into this hand-rolled JWT/cookie auth system, and reusing its var name would be misleading) — used to build the emailed reset link.
- `src/hooks/useAuth.ts` — added `forgotPassword`/`resetPassword` actions to `AuthService`/`useAuth`, following the exact same `request()`/try-catch shape as the existing `login`/`register` actions.
- UI: `src/components/auth/ForgotPasswordForm.tsx` and `src/components/auth/ResetPasswordForm.tsx` (new, structurally mirroring `LoginForm.tsx` — no shared `Input` primitive exists in `src/components/ui`, every existing auth form hand-rolls its `<input>`, so this follows that convention rather than introducing one). `src/app/forgot-password/page.tsx` and `src/app/reset-password/page.tsx` (new, mirroring `src/app/login/page.tsx`'s Header/Footer/back-link shape); the reset page wraps its `useSearchParams()` consumer in a `<Suspense>` boundary per this Next.js version's docs (`node_modules/next/dist/docs/01-app/03-api-reference/04-functions/use-search-params.md`) — required for production builds, optional but included for dev-mode correctness too. `LoginForm.tsx` gained a "Forgot password?" link next to the password field — the actual entry point into the flow.
- `.env.example` — added `RESEND_API_KEY`, `EMAIL_FROM`, `NEXT_PUBLIC_APP_URL`.
- Tests (Vitest, now configured in this repo — see Testing Setup below the Phase Status table if referenced elsewhere): `src/lib/email.test.ts`, `src/app/api/auth/forgot-password/route.test.ts`, `src/app/api/auth/reset-password/route.test.ts` (all following the `login/route.test.ts` mock-scaffolding pattern — `createSupabaseAdminMock`, mocked `rateLimit`, mocked `@/lib/email`), plus two new `useAuth.test.ts` cases for the hook-level `forgotPassword`/`resetPassword` actions. No separate component tests for `ForgotPasswordForm`/`ResetPasswordForm` — there's no existing precedent for testing the auth form components themselves (`LoginForm`/`RegisterForm` have none either), so this follows that established scope boundary rather than introducing a new one unilaterally.
- `npm run type-check` passes (same pre-existing unrelated `BotDifficulty` errors in `gameManager.ts`, untouched). `npm run test:run` passes: 196/196 tests across 26 files (up from the pre-existing suite plus this session's 3 new files).

Not done / explicitly deferred:
- Live end-to-end verification against a real Resend account and a real Supabase project not performed (no live credentials in this environment — same standing caveat as every prior phase's migration/external-service work). Dev-mode smoke test (console-logged reset link, full forgot → reset → old-password-fails → new-password-works → old-session-revoked cycle) recommended before shipping, using `NEXT_PUBLIC_DEV_MODE=true` locally.
- `change-password/route.ts`'s divergent conventions (hand-rolled JWT verify + fallback secret, `bcrypt` not `bcryptjs`, no zod, no rate limit, min-8 not min-6 password) were not touched — flagged as pre-existing tech debt adjacent to this work, not part of its scope.
- No rate-limit coordination across serverless instances — same standing `rateLimit.ts` limitation as every other rate-limited route in this codebase.

Next: no further phases currently planned for the multiplayer/auth surface. Revisit `change-password/route.ts`'s convention drift if it's ever touched for another reason.

### Session: 2026-09-09 — Phase 6

Done:
- `src/lib/server/abandonment.ts` — new `sweepGloballyAbandonedGames()`: queries up to `GLOBAL_SWEEP_BATCH_LIMIT` (5) `in_progress` games where both `white_last_seen_at`/`black_last_seen_at` are non-null and older than `ABANDON_THRESHOLD_MS`, CAS-forfeits each (`status='abandoned', winner_id=null`, guarded by `.eq('status','in_progress')`, same race-safe pattern as the existing per-caller forfeit), and calls `applyRankedResult(updated, null)` for each success — `applyRankedResult`'s existing `winnerId` scoring already resolves `null` (matching neither player) to a 0.5/0.5 draw, confirmed by reading `src/lib/server/applyGameResult.ts` directly, no changes needed there.
- `src/app/api/auth/me/route.ts` — calls `sweepGloballyAbandonedGames()` in its own try/catch, right after the existing `sweepAbandonedGamesForUser` call, so a failure in either sweep never breaks `/me` or masks the other's failure in logs.
- `src/db/schema.ts` — new `games_global_abandon_idx` index on `(status, white_last_seen_at, black_last_seen_at)`, supporting the player-agnostic scan (the Phase 5 indexes are both keyed on a specific player id and don't help a global query). Migration `drizzle/0007_tired_starhawk.sql` (not applied to any live DB — same standing caveat as every prior phase).
- `src/lib/gameManager.ts` — new `forfeitByMutualAbandonment()`, mirroring `forfeitByAbandonment` but calling `this.endGame('draw', 'abandoned')` (colorless, same shape as `offerDraw()`'s `this.endGame('draw', 'draw-agreement')`). No type changes needed — `'draw'`/`'abandoned'` already existed on `GameResult`/`GameEndReason`.
- `src/store/gameStore.ts` — fixed a real bug in `handleRemoteGameUpdate`'s `'abandoned'` branch found while implementing this: it assumed `row.winner_id` was always non-null and would silently compute `abandoningColor = 'white'` for a `winner_id: null` row (since `null === row.white_player_id` is `false`), fabricating a `black-wins` result instead of a draw for any mutual-abandonment game. Now checks `row.winner_id === null` first and calls the new `forfeitByMutualAbandonment()`. Verified `src/app/game/[id]/page.tsx`'s end-game banner renders `result: 'draw'` + `endReason: 'abandoned'` correctly with no page changes needed — it branches purely on `result` for headline text/color and renders `endReason` as a generic parenthetical with no reason-specific special-casing.
- `src/lib/devDb.ts` — added `.not(col, 'is', value)` (only the `'is'` operator, the only one this codebase needs), mirroring how `.neq()`/`.lte()` were added in prior phases, so the global sweep's query runs against `devDb` in dev mode.
- `npm run type-check` passes (same pre-existing unrelated `BotDifficulty` errors in `gameManager.ts`, and the already-stale `.next` validator entries for the deleted `players`/`users` routes, untouched).

Not done / explicitly deferred:
- No real cron/scheduled job — see the narrowed Open Question above. Vercel's free Hobby tier caps cron at 1 run/day, far too infrequent for a 75s abandonment threshold; a GitHub Actions scheduled workflow (or similar free external pinger) hitting a new protected sweep endpoint is the recommended follow-up once there's a concrete reason to build it (e.g. moving to a paid tier, or real traffic volume making the "any user's `/me` call" trigger too sparse in practice).
- No additional wiring points beyond `/me` (e.g. matchmaking/lobby status polls) — `/me` already fires on every authenticated page load for every user, judged sufficient reach for now; can be added trivially later if `/me` traffic turns out to be too sparse.
- Live end-to-end verification against a real Supabase project not performed (no live credentials in this environment — same standing caveat as every prior phase's migration).

Next: no further phases currently planned. The real-cron follow-up above is the leading candidate if this comes up again.

### Session: 2026-09-04 — Phase 5

Done:
- `src/lib/chessEngine.ts`'s `detectWraparoundCharacteristics` — `wraparoundDistance` now derives from `effectiveFileDiff = Math.min(fileDiff, 8 - fileDiff)` (file-axis-only, matching the already-correct `wrapped` flag) instead of a formula that also wrapped the rank component. `wraparoundPath` now traces real intermediate squares for sliding moves (stepping file `% 8` in the wrap-aware direction, rank never wrapped) instead of the hardcoded `[from, to]`; knight moves keep `[from, to]` since knights jump.
- `src/lib/timeControls.ts` — `TIME_CONTROL_PRESETS` widened from one preset per bucket to `Record<TimeControlBucket, TimeControlPreset[]>`, each preset carrying a stable `id`. Every bucket's original value stays as its first/default entry (`getDefaultPreset`); one alternate increment variant added per bucket (e.g. Blitz gets `blitz-180+2` alongside `blitz-300+0`). New `findPreset(bucket, presetId)` looks a specific one up.
- `src/app/api/matchmaking/join/route.ts` — `joinSchema` now requires `presetId`; the server resolves it via `findPreset` (400 if unknown for that bucket) rather than trusting client seconds. Candidate scan gained `.eq('initial_time_sec', ...).eq('increment_sec', ...)` so pairing matches on the exact preset, not just the bucket. Candidate loop also gained a ranked-only rating-band check (`src/lib/matchmakingConfig.ts`: `RATING_BAND_BASE=100`, `RATING_BAND_WIDEN_PER_SEC=5`) — an out-of-band candidate is skipped (not expired), using the previously write-only `ratingSnapshot` column for the first time.
- `src/db/schema.ts` — `matchmakingQueue`'s `pairingIdx` extended to include `initialTimeSec`/`incrementSec`. `games` gained two new indexes (`games_white_player_status_idx`, `games_black_player_status_idx`) supporting the sweep query below (previously `games` had no indexes at all beyond its PK). Migration `drizzle/0006_worried_purifiers.sql` (not applied to any live DB — same standing caveat as every prior phase).
- `src/lib/server/abandonment.ts` — new `sweepAbandonedGamesForUser(userId)`: fetches all of the caller's `in_progress` games and reuses `recordHeartbeatAndCheckAbandonment` unchanged for each one. `src/app/api/auth/me/route.ts` calls it (try/catch-wrapped, non-blocking) after resolving the caller's identity — since `/me` fires on every authenticated page load, this closes most of the "both players abandoned simultaneously" gap without any cron.
- `src/app/play/unboxed/quick-match/page.tsx` — added a second-level "Preset" picker below the bucket grid, sourced from `TIME_CONTROL_PRESETS[timeControl]`; switching buckets resets to that bucket's default preset. `src/app/play/unboxed/private/page.tsx` updated to read each bucket's default via `getDefaultPreset` instead of the old single-preset-per-bucket shape (its own behavior is unchanged — still sends raw client-trusted seconds, still not part of the matchmaking pairing pool).
- `npm run type-check` passes (same pre-existing unrelated `BotDifficulty` errors in `gameManager.ts`, untouched).

Verification performed:
- Direct engine-level test (`npx tsx`, not committed): replayed a move sequence including the canonical `h1→a1` wraparound rook slide and confirmed `wraparoundDistance` now reports `1` with `wraparoundPath: ["h1","a1"]` (previously `7`/`[from,to]` only coincidentally correct in form, wrong in distance); ordinary moves reported correct short distances and full intermediate-square paths (e.g. `a2-a4` → distance `2`, path `["a2","a3","a4"]`).
- Scripted HTTP smoke tests (dev mode/`devDb`, not committed): two users joining the same bucket with different `presetId`s do not match each other; two joining with the same `presetId` do, with the resulting game's `initial_time_sec`/`increment_sec` matching that preset exactly; an unknown `presetId` for a bucket is rejected 400. Rating-band: built a real >100-point rating gap via decisive ranked games between two accounts, confirmed an immediate join across that gap does *not* match (band=100 at t=0), then confirmed a fresh pair with the same gap *does* match once one side has waited long enough in real time for the band to widen past the gap. Full Phase 3 matchmaking regression suite (guest-ranked-403, ranked match + ELO, casual no-rating-change, solo join/leave, concurrency race) re-run and passing after adding the now-required `presetId` field. Abandonment sweep: two users start a game and neither ever calls the game's own `/heartbeat` route again; after the threshold, one of them calling `GET /api/auth/me` alone flips the game to `abandoned` with the correct winner — confirmed the single-game heartbeat path was never invoked for this game during the test.
- Manual browser verification (`claude-in-chrome`, dev server + dev-mode `devDb`): quick-match hub renders the new Preset picker under Time Control; switching buckets correctly resets and re-renders that bucket's presets (confirmed Blitz→Rapid updates both the highlighted bucket card and the preset list from `5+0`/`3+2` to `10+0`/`10+5`); clicking Find Match sends a request that reaches the server's business logic (confirmed via network inspection: a stale leftover test game returned 409 "already in a game", not a 400 validation error, proving `presetId` was accepted). Private lobby hub page still renders its five time-control shortcuts correctly (`1+0`/`5+0`/`10+0`/`30+0`/Untimed) after the `getDefaultPreset` refactor.

Not done / explicitly deferred:
- Password-reset email flow — still fully deferred, not part of this session's scope (see Open Questions).
- No cron/background worker added anywhere — the sweep, like every other mechanism in this codebase, is purely request-triggered. A game where *neither* player ever authenticates again anywhere in the app still never gets swept (narrower version of the old Open Question, not eliminated).
- Multi-preset time controls capped at one alternate per bucket, no custom/user-defined presets.
- `npm run lint` not attempted this session — already flagged broken pre-existing since the Phase 2 session log, unrelated to this session's changes.

Next: no further phases are currently planned. Remaining Open Questions (password-reset email flow, expanding presets further, and the narrower simultaneous-abandonment gap) are the candidates if more work is picked up later.

### Session: 2026-09-04 — Phase 4

### Session: 2026-09-04 — Phase 4

Done:
- `src/db/schema.ts` — `games` gains `whiteLastSeenAt`/`blackLastSeenAt` (nullable timestamptz). Migration `drizzle/0005_large_magma.sql` (not applied to any live DB — same standing caveat as every prior phase).
- `src/lib/abandonmentConfig.ts` (new) — `HEARTBEAT_INTERVAL_MS` (20s) and `ABANDON_THRESHOLD_MS` (75s), shared between client and server so the client bundle doesn't need to import the server-only `supabaseAdmin` module just to read a constant.
- `src/lib/server/abandonment.ts` (new) — `recordHeartbeatAndCheckAbandonment(game, callerColor, callerId)`: refreshes the caller's own presence, and if the opponent's presence is stale past the threshold, CAS-forfeits the game (`status: 'abandoned', winner_id: caller`) and calls `applyRankedResult` (mode-agnostic, no-ops for non-ranked) exactly as any other decisive result would.
- New route `POST /api/games/[gameId]/heartbeat` (unrate-limited, same convention as `GET /api/matchmaking/status` / `GET /api/lobbies/[lobbyId]`) — the client's poll target; a no-op 200 (not an error) once the game is no longer `in_progress`, so polling can just stop cleanly.
- `move/route.ts` and `draw-offer/route.ts` also refresh the actor's own `<color>_last_seen_at` directly in their existing update payload (non-terminal actions only — resign/draw-accept/claim-timeout end the game, so there's no "still in progress" period left to refresh presence for). `matchmaking/join/route.ts` and `lobbies/join/route.ts` initialize both colors' last-seen at game creation.
- `src/lib/gameManager.ts` — added `GameManager.forfeitByAbandonment(color)` (mirrors the existing `resign()`, but tags `endReason: 'abandoned'` — a value `GameEndReason` already included in `src/types/game.ts`, unused until now) since the existing `resign()`/`offerDraw()` were the only public ways to reach a terminal state and neither fit semantically.
- `src/store/gameStore.ts` — `subscribeToGame` now also starts a `heartbeatIntervalId` (independent of Realtime — plain `fetch`, so it works in dev mode too), cleared in `unsubscribeFromGame` and when `initializeMultiplayerGame` replaces a stale subscription. `handleRemoteGameUpdate` gained a `row.status === 'abandoned'` branch (mirroring the existing `'completed'` branch) so both the forfeiting player's own next sync and the survivor's immediate heartbeat response drive the same local `GameManager.forfeitByAbandonment()` path — no new UI component needed since `src/app/game/[id]/page.tsx`'s existing endReason-driven banner already renders any `GameEndReason` string.
- `src/lib/chessEngine.ts` — fixed `isWraparound` (previously hardcoded `true` on every move regardless of variant). Investigation found the wraparound board only ever wraps the **file** axis (every move-generation branch applies `% 8` to file, never rank), so `detectWraparoundCharacteristics` now derives `wrapped = fileDiff > 4` — independent of piece type, and correct for sliding pieces, knights, and kings alike (verified: two squares are wrap-adjacent iff going around is shorter than going direct). Left `wraparoundDistance`/`wraparoundPath` untouched (see new Open Question — their formula has its own latent inaccuracy, but no confirmed UI consumer beyond `isWraparound` itself, so out of scope for this fix).
- Deleted `src/app/api/players/route.ts` and `src/app/api/users/route.ts` — both queried a `players` table absent from `src/db/schema.ts` and had zero callers anywhere in the client (confirmed via grep); resolves the matching Open Question.
- `npm run type-check` passes (same pre-existing unrelated `BotDifficulty` errors in `gameManager.ts`, untouched).

Verification performed:
- Scripted HTTP smoke tests (dev mode/`devDb`, not committed): non-participant heartbeat → 403; heartbeat on a healthy in-progress game is a normal no-op; heartbeat on an already-`completed` game returns 200 (not an error); a real timing-based test (no mocked clock — the script actually waits) had one side heartbeat once then go silent while the other heartbeated every 15s, confirming the forfeit fires at exactly the 75s threshold, `GET /api/games` reflects `status: 'abandoned'`, and for a ranked game `rating_change_white/black` came back as exact opposites, applied the same as any other decisive result.
- Direct engine-level test (`npx tsx`, not committed, mirroring the Phase 1 session's verification style): replayed a real move sequence ending in a genuine wraparound rook slide (`h1-a1`, fileDiff=7) alongside several ordinary moves (pawn pushes, a vertical rook move, a one-square horizontal rook move) — confirmed every ordinary move now reports `isWraparound: false` (previously all `true`) and the wrap move alone reports `true`.
- Manual browser verification (`claude-in-chrome`, dev server + dev-mode `devDb`): started a casual quick-match game between two guest identities (one browser tab, one via `curl`, per the established two-identity convention), let the `curl` identity go silent immediately after being matched, and confirmed the browser tab — with zero manual action — transitioned on its own from "In Progress" to "Finished — White Wins — 1-0 White won (abandoned)" once its own heartbeat detected the stale opponent. Separately, played a real game vs. the bot, driving pieces through a legal `h1-a1` wraparound rook move via the UI (confirmed the move was offered as a legal target, distinctly from the ordinary `h2`/`h3` targets) to confirm the fix doesn't affect move legality, only the informational flag.

Not done / explicitly deferred:
- No sweep for the case where both players go silent simultaneously (nobody left to run the lazy check) — see new Open Question. Would need a cron/background worker to close fully; out of scope, consistent with this codebase's no-worker architecture everywhere else.
- `wraparoundDistance`/`wraparoundPath` were not corrected despite being adjacent to the `isWraparound` fix and having their own latent inaccuracy — see new Open Question; deliberately scoped out since no confirmed UI consumer needs them today.
- `npm run lint` not attempted this session — already flagged broken pre-existing in the Phase 2 session log, unrelated to this session's changes.

Next: no further phases are currently planned — Phases 0–4 cover the full original scope (auth hardening, server-authoritative moves, private lobbies, ranked matchmaking + ELO, polish). Remaining Open Questions above (email/password-reset flow, multi-preset time controls, matchmaking rating-range widening, the `wraparoundDistance` formula, and the simultaneous-double-abandonment gap) are the candidates if more work is picked up later.

### Session: 2026-09-04 — Phase 3

Done:
- `src/db/schema.ts` — new `user_ratings` table (per-`(user_id, time_control)` ELO record: `rating`/`peakRating` default 1200, `gamesPlayed`/`wins`/`losses`/`draws`, unique index on `(userId, timeControl)`) and new `matchmaking_queue` table (`userId`, `queueType: 'ranked'|'casual'`, `timeControl`, `initialTimeSec`/`incrementSec`, `ratingSnapshot`, `status: waiting|matched|cancelled|expired`, `matchedGameId`, `expiresAt`, composite index on `(queueType, timeControl, status, createdAt)` for the FIFO scan). `games.mode`/`GameMode` widened to add `'casual'` — a plain `text` column with no CHECK constraint, so this produced no SQL in the generated migration, only the two new tables did (`drizzle/0004_cultured_dust.sql`, not applied to any live DB — same standing caveat). Rows in both new tables are created lazily (ratings only when a ranked game actually completes; queue rows only on join) — no eager seeding anywhere.
- `src/lib/elo.ts` (new) — pure `getKFactor`/`expectedScore`/`computeRatingDelta` per the Key Decisions formula (K=40 <10 games, K=20 at ≥2000, K=32 otherwise).
- `src/lib/timeControls.ts` (new) — the fixed 4 matchmaking presets (Bullet 60s/Blitz 300s/Rapid 600s/Classical 1800s, all +0 increment), closing the matching Open Question. `src/app/play/unboxed/private/page.tsx`'s lobby-picker UI now sources its numeric values from this same module instead of its own hardcoded copies.
- `src/lib/server/applyGameResult.ts` (new) — `applyRankedResult(game, winnerId)`, called from all four places a game can transition to `completed`: `src/app/api/games/[gameId]/move/route.ts` (both the timeout-loss branch and the `result.gameEnd` branch), `resign/route.ts`, `draw-accept/route.ts`, `claim-timeout/route.ts`. No-ops immediately for any non-`'ranked'` mode; for ranked games it fetches-or-lazily-creates both players' `user_ratings` rows for the game's bucket, computes symmetric deltas via `elo.ts` using pre-update values on both sides, updates both rows, and writes `games.rating_change_white/black`. Wrapped in try/catch internally (logs, never throws) so a rating-bookkeeping failure can't appear to undo an already-resolved game. `draw-offer/route.ts` needed no change (confirmed it never ends a game).
- New routes under `src/app/api/matchmaking/`: `POST /join` (the core pairing endpoint — auth → rate-limited 10/hour per user → guest-blocked for `queueType:'ranked'` → rejects if already in an in-progress game or already queued → two-sided compare-and-swap extension of the Phase 2 lobby-join pattern: scans up to 5 FIFO candidates in the same `queueType`+`timeControl` bucket, attempts `.update({status:'matched'}).eq('status','waiting').single()` on each in order until one succeeds, creates the `games` row directly with `mode: queueType` and no `lobby_id`, or falls back to inserting itself as `'waiting'` with a 2-minute TTL if no candidate could be claimed), `POST /leave` (CAS cancel; if raced by a concurrent match, returns 409 with `matchedGameId` so the client can redirect instead of erroring), `GET /status` (unrate-limited poll target, mirrors `GET /api/lobbies/[lobbyId]`'s lazy-expire-on-read pattern).
- `src/store/gameStore.ts` — widened the four Phase 2 `mode === 'private'` checks (`makeMove`/`resignGame`/`offerDraw`/`acceptDraw`) to `mode !== 'bot'`, since the server routes were already fully mode-agnostic and only the client was hardcoded to the single Phase 2 mode string. No other store changes — `initializeMultiplayerGame` needed none (already mode-agnostic), and queue/waiting-room state deliberately stays as page-local `useState` rather than joining the store, matching the established convention from the Phase 2 lobby waiting room.
- New pages: `src/app/play/unboxed/quick-match/page.tsx` (hub — Ranked/Casual toggle, disabled+hinted for guests on Ranked, the 4-preset time-control picker, "Find Match") and `src/app/play/unboxed/quick-match/[queueId]/page.tsx` (waiting room — Realtime + 5s poll fallback, redirect-on-match, "Cancel Search"), both closely mirroring the Phase 2 private-lobby pages' structure. Dashboard's 2-up card grid became 3-up with a new "Quick Match" card.
- `src/app/api/auth/guest/route.ts` — deleted the dead eager `user_ratings` seeding loop (targeted a nonexistent table/shape, silently swallowed by its own try/catch) per the matching Open Question; nothing replaces it since rating rows are created lazily in `applyGameResult.ts` instead.
- `src/lib/devDb.ts` — added `.neq()` support (needed by the matchmaking candidate scan's `user_id != self` filter; was previously used against real Supabase in `users/profile/route.ts` but not implemented in the dev-mode mock) and a declared `matchmaking_queue` table entry (functionally a no-op since `devDb.from()` already auto-creates missing tables, added for consistency with the existing declared-table list).
- Found and fixed a real, unrelated pre-existing bug during verification: `src/app/api/auth/register/route.ts` never set `is_active` on the inserted row, relying on the schema's `default(true)` — which real Postgres applies but the `devDb` mock does not (it only special-cases `id`/`created_at`). Every registered (non-guest) account was therefore permanently unable to log in under dev mode (`login/route.ts` rejects `!is_active` as "Account is deactivated"), which would have made the entire ranked path unreachable in dev mode. Fixed by setting `is_active: true` explicitly, matching the guest route's existing convention.
- Dependency environment fix: `node_modules` had `drizzle-kit@0.18.1` installed (predates the `generate`/`migrate` command names and the `defineConfig` API `drizzle.config.ts` already used) despite `package.json` requiring `^0.31.10` — `npm ls` confirmed `invalid: drizzle-kit@0.18.1 ... from the root project`. Reinstalled to `0.31.10` to match; not a Phase 3 code change but required to generate this session's migration at all.
- `npm run type-check` passes (same pre-existing unrelated `BotDifficulty` errors in `gameManager.ts`, untouched).

Verification performed:
- Scripted HTTP smoke test (dev mode/`devDb`, not committed) using fake `X-Forwarded-For` values per test user to avoid the register/login IP rate limits: guest ranked-join → 403; two registered users join the same ranked blitz bucket sequentially → second call returns `matched` with a correct `games` row (`mode:'ranked'`, correct time fields, opposite colors, no `lobby_id`); drove that game to completion via resign and confirmed `games.rating_change_white/black` came back as exactly `-20`/`+20` (both players provisional at 1200, K=40, decisive result) with the two sides' deltas exact opposites; casual guest-vs-guest match completed via resign with **no** rating changes written; solo join+leave flips to `cancelled` and a later joiner in the same bucket correctly does not match the cancelled row (joins waiting itself instead); concurrency race — two users joining the same casual bucket via `Promise.all` with no intervening await resolved to exactly one shared game (one `matched`+one `waiting`, no double-pairing, no dropped player). Separately exercised `GET /api/matchmaking/status`: reflects `waiting`→`matched` correctly, 403s for a non-owning user, 404s for a bad id.
- Manual browser verification (`claude-in-chrome`, dev server + dev-mode `devDb`, using a pre-existing guest session already logged into the browser profile): dashboard renders the new 3-up grid with the "Quick Match" card; hub page correctly disables Ranked with a "Sign up to play ranked" hint for the guest session; selected Casual/Blitz and clicked Find Match, landing on the waiting page with "Finding an Opponent" / Searching UI; joined the same casual/blitz pool from a second guest identity via `curl` (to avoid cookie collision with the browser tab); the waiting page's 5s poll auto-redirected the browser into `/game/[id]` within one polling cycle; confirmed "You are White"/"Casual" mode badge rendered correctly; played e2-e4 by clicking the board and confirmed it applied instantly in the UI and persisted server-side (`GET /api/games?id=...` showed the move in `moves` and turn flipped to black) — this is the first real confirmation that the Phase 2 store's move path (now gated on `mode !== 'bot'` instead of `mode === 'private'`) correctly covers the new non-private multiplayer modes end-to-end through the actual UI, not just via direct API calls.
- Did not verify: Realtime firing against a live (non-dev) Supabase project (same standing caveat as every prior phase — no live credentials in this environment); the 2-minute queue-entry TTL's actual expiry behavior end-to-end (would require either waiting 2 real minutes or temporarily shortening the TTL in code, neither done this session — the lazy-expire code path itself is shared with, and already exercised via, the Phase 2 lobby-expiry logic it was modeled on, so the risk is judged low, but this is not the same as a direct test).

Not done / explicitly deferred:
- No rating-range widening for matchmaking pairing — v1 is pure FIFO within a `queueType`+`timeControl` bucket, per the plan's minimal-viable scope. A skilled player could theoretically be paired with a much lower-rated one in a quiet bucket; acceptable for v1, revisit if it becomes a real complaint once there's real traffic.
- No abandonment/disconnect handling for ranked/casual games, same as the existing private-lobby gap (see the existing Open Question above) — a matched game with no forfeit path if a player just closes the tab applies equally here.
- `ratingSnapshot` on queue rows is written but not yet used for anything (informational placeholder for the future rating-range widening above).
- `npm run lint` not attempted this session — already flagged broken pre-existing in the Phase 2 session log, unrelated to this session's changes.

Next: Phase 4 — polish. Leading candidates from the accumulated Open Questions: abandonment/disconnect forfeiture (now relevant to three of four multiplayer paths — private, ranked, casual), the `isWraparound`-always-true cosmetic bug, and deciding the fate of the legacy `players` table question.

### Session: 2026-08-27 — Phase 2

Done:
- `src/db/schema.ts` — new `lobbies` table (`host_id`, `invite_code` unique, `status` waiting/active/cancelled/expired, `variant`, `time_control`/`initial_time_sec`/`increment_sec`, `host_color_preference`, `game_id`, `expires_at`, `joined_at`, `cancelled_at`). No `rated` column at all — structurally forecloses rated private games rather than relying on an app-level check Phase 3 could forget. `games.lobbyId` now has its FK to `lobbies.id`. The two tables reference each other (`lobbies.gameId` → `games.id`, `games.lobbyId` → `lobbies.id`); TypeScript can't infer that circular pair without help, so both use `.references((): AnyPgColumn => ...)` — a type-annotation-only fix, verified to produce byte-identical generated SQL to the naive `() => ...` form. Generated migration `drizzle/0003_thankful_squadron_sinister.sql` (not applied to any live DB — same deploy-time caveat as prior phases).
- `src/lib/inviteCode.ts` (new) — `generateInviteCode()`, 6 chars via `nanoid`'s `customAlphabet`, excludes ambiguous `0/O`/`1/I`.
- New routes under `src/app/api/lobbies/`: `POST /` (create, rate-limited 10/hour per user), `GET /[lobbyId]` (host-only status fetch, intentionally unrate-limited — it's the waiting room's polling fallback), `POST /join` (rate-limited 20/15min per IP since the abuse vector is invite-code guessing; atomic claim via `.update().eq('status','waiting')` closes the two-simultaneous-joiners race; writes the `games` row directly rather than through `POST /api/games`, since that route's schema doesn't cover `variant`/`time_control`/`lobby_id`), `POST /[lobbyId]/cancel` (host-only, waiting-only).
- `src/store/gameStore.ts` — added `activeGameId`/`myColor`/`realtimeChannel`/`drawOfferedBy` state; `initializeMultiplayerGame(gameId, userId)` (reconstructs via the existing `loadGameManager` from `src/lib/server/gameSession.ts`, which has no server-only imports and works fine client-side); `subscribeToGame`/`unsubscribeFromGame` (Supabase Realtime `postgres_changes` on the `games` row, skipped gracefully in dev mode where `supabase` resolves to the `devDb` mock with no `.channel()`); a `'private'` branch in `makeMove` (POST to the Phase 1 move endpoint, no optimistic local apply — only calls `gameManager.makeMove()` locally after the server confirms, as view-sync); `resignGame`/`offerDraw` branch the same way; new `acceptDraw()` action wires up the Phase 1 `draw-accept` endpoint (the Phase 1 draw flow is offer-then-accept, not instant, unlike the local bot-mode `offerDraw()` — the private-mode UI needed to account for that two-step shape, which wasn't explicit in the plan going in).
- New pages: `src/app/play/unboxed/private/page.tsx` (lobby hub — create with a time-control picker, or join by code), `src/app/play/unboxed/private/[lobbyId]/page.tsx` (host waiting room — invite code, copy actions, Realtime + 5s poll fallback, cancel), `src/app/game/[id]/page.tsx` (new — no game-by-id page existed before this; mirrors the bot page's board/info/history layout). Dashboard's single "Play vs Bot" card became a 2-up grid with a new "Play with a Friend" card.
- `npm run type-check` passes (same pre-existing unrelated `gameManager.ts` `BotDifficulty` errors as prior phases, untouched).

Verification performed:
- Scripted HTTP smoke test (dev mode/`devDb`, not committed) covering the full lobby lifecycle: create → host-only 403 for a non-host status check → self-join rejected 400 → join succeeds with correct color/game creation (`mode:'private'`, both time fields, `lobby_id` set) → a third joiner on the now-active code gets 409 → lobby row flips to `active` with `game_id` → drove two real moves through the Phase 1 move endpoint on the lobby-created game → separate cancel-then-join-a-cancelled-lobby flow gets 409 → garbage invite code gets 404. All passed as expected.
- Manual browser verification (`claude-in-chrome`, dev server + dev-mode `devDb`): dashboard renders the new card; lobby hub renders the time-control picker; created a real lobby and landed in the waiting room with a live invite code; joined that exact lobby from a second identity (via curl, to avoid cookie collision between two tabs in the same browser profile) and confirmed the waiting room's 5-second poll fallback (dev mode has no Realtime — see below) auto-navigated the host into `/game/[id]`; played a move as each color (one via curl, one by actually clicking the board) and confirmed both persisted and the turn indicator/move list updated correctly.
- Found and fixed a real bug during that manual pass: `subscribeToGame` called `unsubscribeFromGame()` at its start to close any stale Realtime channel, but `unsubscribeFromGame` also reset `activeGameId`/`myColor`/`drawOfferedBy` — which clobbered the values `initializeMultiplayerGame` had just set moments earlier, so every multiplayer game load rendered "Couldn't load this game." even though the API calls and board reconstruction were all succeeding. Fixed by having `initializeMultiplayerGame` close a stale channel directly instead of routing through `unsubscribeFromGame`, so that function's full reset is now only ever triggered by an actual page-unmount leave.

Not done / explicitly deferred:
- Realtime does not fire in dev mode (`supabase` resolves to `devDb`, which has no `.channel()`) — the lobby waiting room has an explicit 5s poll fallback for this, but in-game move sync does not (polling every move would be noisy); dev-mode users need a manual refresh to see the opponent's move without a real Supabase project. Against a real Supabase project both paths should work via genuine Postgres Changes — not verified against a live project in this session (no `DATABASE_URL`/live Supabase credentials in this environment, same caveat as every prior phase's migration).
- Abandonment/disconnect handling — see new Open Question above.
- `npm run lint` (`next lint`) failed with "Invalid project directory provided, no such directory: lint" — appears to be a pre-existing config issue unrelated to this session's changes (not investigated further, not part of this phase's verification plan).

Next: Phase 3 — ranked matchmaking + ELO. `src/lib/elo.ts`, a `user_ratings` table, and matchmaking routes all still need to be created from scratch (confirmed via investigation at the start of this session — none of it exists yet, despite Key Decisions already having specified the ELO formula). Start by rewriting `src/app/api/auth/guest/route.ts`'s stale `user_ratings` seeding (see Open Questions) once the real schema exists, since it's currently seeding a shape Phase 3 will replace anyway.

### Session: 2026-08-26 — Phase 1

Done:
- `src/db/schema.ts` — `games` table extended with `time_control`, `initial_time_sec`, `increment_sec`, `white_time_ms`, `black_time_ms`, `fen` (cached fast-read only), `turn`, `lobby_id` (no FK yet — `lobbies` table doesn't exist until Phase 2), `rating_change_white/black`, `last_move_at`, `draw_offered_by`. Generated migrations `drizzle/0001_crazy_spencer_smythe.sql` and `drizzle/0002_glamorous_madame_web.sql` (not applied to any live DB — same deploy-time caveat as Phase 0's `0000`).
- `src/lib/server/gameSession.ts` (new) — `loadGameManager(row)` reconstructs a `GameManager` per-request by replaying `row.moves` through `makeMove()` from a fresh game (see Key Decisions above for why this is mandatory, not just cautious, for the wraparound variant). Throws `GameReplayError` if a stored move fails to replay (would indicate corrupted data — surfaced as a 500, not silently swallowed).
- `src/lib/server/authUser.ts` (new) — shared `getAuthUserId(request)` helper (cookie or bearer token) used by all the new game routes.
- New routes, all under `src/app/api/games/[gameId]/`: `move` (the core server-authoritative move endpoint — auth → player-in-game check → turn check → server-computed clock/timeout check → replay-reconstruct → `GameManager.makeMove()` → persist → respond), `resign`, `draw-offer`, `draw-accept`, `claim-timeout` (re-derives elapsed time server-side, doesn't trust the caller's claim that the opponent timed out).
- `src/app/api/games/route.ts` (from Phase 0) needed no further changes — already aligned to `white_player_id`/`black_player_id`, and the move route's game creation flows through it as-is for now (Phase 2 will add a dedicated lobby → game creation path).
- `npm run type-check` passes (same pre-existing unrelated `gameManager.ts` `BotDifficulty` errors as Phase 0, untouched).

Verification performed:
- Standalone script (`npx tsx`, not committed) using `GameManager` directly: played a scripted opening that produced a genuine wraparound pawn capture (a4×h5, wrapping the file), then reconstructed a second `GameManager` from scratch by replaying the exact move list. Resulting board position and turn were byte-identical (`JSON.stringify` compare) to the live game's position — confirms replay-based reconstruction is correct, including for wraparound-specific moves.
- Live HTTP smoke test against `npm run dev` (dev mode / `devDb`): created a `mode:'private'` game between a logged-in user and a guest via `POST /api/games`, then drove it through `POST /api/games/[gameId]/move`. Confirmed: black moving before white is rejected 409 "Not your turn"; white moving twice in a row is rejected 409; a legal move (e2-e4, e7-e5) succeeds and persists (`GET /api/games?id=...` shows `moves.length` incrementing and `turn` flipping correctly); an illegal move (e4-e6, no piece there to jump like that) is rejected 400; `POST .../resign` ends the game with `status:'completed'` and the correct `winner_id`.
- Confirmed live (not just from reading the code) that `games.fen` stays frozen at the starting-position FEN across real moves in an unboxed game — matches the Key Decisions finding above and confirms the move-persistence code correctly does NOT depend on it for anything but display.

Not done / explicitly deferred:
- Client-side wiring (`useGameStore.makeMove` branch, `useGameRealtime` hook, Realtime subscriptions) is Phase 2 scope — Phase 1 is deliberately API-only per the plan, verified via script/HTTP rather than UI.
- No load/perf testing of the replay-reconstruction approach against long games — acceptable per the plan's reasoning (games are short), revisit only if it becomes a real bottleneck.
- The `fen` column bug noted above (`isWraparound` always true) was found but not fixed — out of Phase 1 scope, flagged in Open Questions.

Next: Phase 2 — private lobbies over Supabase Realtime.

### Session: 2026-08-26 — Phase 0

Done:
- `src/lib/jwt.ts` (new) — centralized `JWT_SECRET` resolution (throws if unset outside dev mode) + `signAuthToken`/`verifyAuthToken`. Replaced ad-hoc `process.env.JWT_SECRET || 'hardcoded-default'` in `login`, `guest`, `me`, `logout` routes.
- `src/lib/rateLimit.ts` (new) — in-memory sliding-window limiter. Applied: login 5/15min per IP, register 3/hour per IP, guest 10/hour per IP.
- `src/app/api/auth/me/route.ts` — now checks for an active, non-expired `user_sessions` row in addition to JWT signature validity, so a deactivated session (logout) actually revokes access instead of only clearing the client cookie.
- `src/app/api/auth/login/route.ts` — session insert now explicitly sets `is_active: true` (previously relied on an implicit DB default that the dev-mode mock doesn't apply).
- Standardized `sameSite: 'lax'` across `login`/`logout` cookie-set calls (previously `strict` on those two, `lax` on `guest` — inconsistent).
- `src/types/game.ts` — `GameMode` widened from `'bot'` to `'bot' | 'private' | 'ranked'`. No downstream breakage found (grepped all usages).
- `src/app/api/games/route.ts` — rewritten against the real `games` schema (`white_player_id`/`black_player_id`), dropping the stale `players`-table join that referenced nonexistent columns.
- `src/lib/devDb.ts` — extended with `.order()`, `.limit()`, `.gte()`, `.lte()`, `.in()` (previously only `.eq()`/`.or()`/`.single()`), and added a `games` table entry, so dev mode doesn't silently break on the rewritten games route or later matchmaking-range queries.
- Wired up Drizzle: installed `drizzle-orm` + `drizzle-kit` (were referenced in `package.json` scripts but never actually installed), `drizzle.config.ts`, `src/db/schema.ts` (captures `users`, `user_sessions`, `games` as they actually exist/are used today, including `is_guest` which `guest/route.ts` already wrote to without any formal schema declaring it). Generated initial migration: `drizzle/0000_sharp_celestials.sql`. Added `DATABASE_URL` to `.env.example`.
- `npm run type-check` passes for all changed files. Pre-existing, unrelated `BotDifficulty` type errors remain in `src/lib/gameManager.ts` (lines ~635-730) — not touched by this session, not a regression.

Not done / explicitly deferred:
- Migration has **not** been applied to any live database (`npm run db:migrate` not run — no `DATABASE_URL` configured in this environment). Running it against the real Supabase project is a deploy-time step for whoever owns those credentials.
- `src/lib/supabase.ts`'s hand-written `Database` type was **not** yet replaced with Drizzle-derived types — left as-is to avoid a large mechanical diff in the same pass as the hardening changes; do this at the start of Phase 1 when the `games` table gets its multiplayer columns anyway.
- Manual verification of rate limiter / session revocation behavior against a running dev server was not performed in this pass — recommend doing so before Phase 1 starts (see plan's Phase 0 verification section).

Next: Phase 1 — server-authoritative move validation. Start with the FEN round-trip verification for `WraparoundChessEngine` (see Key Decisions) before writing `src/lib/server/gameSession.ts`.
