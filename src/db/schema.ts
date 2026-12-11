import { sql } from 'drizzle-orm';
import { pgTable, uuid, text, boolean, integer, timestamp, jsonb, uniqueIndex, index, type AnyPgColumn } from 'drizzle-orm/pg-core';

// Source of truth for the Supabase Postgres schema, replacing the
// hand-written `Database` type in src/lib/supabase.ts. This migration
// captures the schema as it actually exists today (including columns like
// `is_guest` that were already being written to by src/app/api/auth/guest
// before any migration formally declared them) — see
// docs/MULTIPLAYER_PROGRESS.md for the reconciliation history.

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  email: text('email'),
  username: text('username').notNull().unique(),
  displayName: text('display_name'),
  bio: text('bio'),
  avatarUrl: text('avatar_url'),
  country: text('country'),
  timezone: text('timezone'),
  birthDate: text('birth_date'),
  isVerified: boolean('is_verified').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  isGuest: boolean('is_guest').notNull().default(false),
  lastSeen: timestamp('last_seen', { withTimezone: true }).notNull().defaultNow(),
  premiumUntil: timestamp('premium_until', { withTimezone: true }),
  fideRating: integer('fide_rating'),
  preferredTimeControl: text('preferred_time_control'),
  playstyleTags: text('playstyle_tags').array(),
  totalGames: integer('total_games').notNull().default(0),
  wins: integer('wins').notNull().default(0),
  losses: integer('losses').notNull().default(0),
  draws: integer('draws').notNull().default(0),
  currentRating: integer('current_rating').notNull().default(1200),
  peakRating: integer('peak_rating').notNull().default(1200),
  profileVisibility: text('profile_visibility').notNull().default('public'),
  allowFriendRequests: boolean('allow_friend_requests').notNull().default(true),
  showOnlineStatus: boolean('show_online_status').notNull().default(true),
  passwordHash: text('password_hash'),
});

export const userSessions = pgTable('user_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  deviceInfo: jsonb('device_info'),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  isActive: boolean('is_active').notNull().default(true),
});

// Forgot/reset-password flow: a separate table (not columns on `users`)
// mirrors why `userSessions` is split out — supports multiple outstanding
// reset requests cleanly, keeps `users` free of transient auth-flow state,
// and gives single-use tracking (`usedAt`) for free. `tokenHash` is the
// SHA-256 of a random 256-bit token; the raw token is only ever emailed to
// the user, never stored (same reasoning as never storing `password_hash`
// plaintext). See docs/MULTIPLAYER_PROGRESS.md.
export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
}, (table) => ({
  userIdx: index('password_reset_tokens_user_id_idx').on(table.userId),
}));

// Email verification: same shape and reasoning as passwordResetTokens (only
// the SHA-256 of the emailed token is stored, single use via usedAt). Kept as
// its own table so a verification link can never be replayed as a reset link.
// `purpose` 'verify' confirms the account's current email; 'change_email'
// confirms a new one and swaps it in. `email` is the address the link was
// sent to, so a link only ever vouches for that address (null on rows issued
// before the column existed, which are treated as invalid).
export const emailVerificationTokens = pgTable('email_verification_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  purpose: text('purpose').notNull().default('verify'),
  email: text('email'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
}, (table) => ({
  userIdx: index('email_verification_tokens_user_id_idx').on(table.userId),
}));

// Phase 2: private invite-code lobbies. A lobby is a pre-game handshake —
// once a second player joins, a `games` row is created and the lobby just
// points at it (`gameId`) for the host's waiting-room to redirect on. No
// `rated` column exists here at all: private/lobby games can never be rated
// (matchmaking-only), enforced structurally rather than as an app-level
// check that Phase 3 could forget.
export const lobbies = pgTable('lobbies', {
  id: uuid('id').primaryKey().defaultRandom(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  hostId: uuid('host_id').notNull().references(() => users.id),
  inviteCode: text('invite_code').notNull().unique(),
  status: text('status').notNull().default('waiting'), // 'waiting' | 'active' | 'cancelled' | 'declined' | 'expired'
  variant: text('variant').notNull().default('unboxed'),
  timeControl: text('time_control'), // 'bullet' | 'blitz' | 'rapid' | 'classical', null = untimed
  initialTimeSec: integer('initial_time_sec'),
  incrementSec: integer('increment_sec'),
  hostColorPreference: text('host_color_preference').notNull().default('random'), // 'white' | 'black' | 'random'
  gameId: uuid('game_id').references((): AnyPgColumn => games.id),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  joinedAt: timestamp('joined_at', { withTimezone: true }),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  // A direct challenge from the friends list: only this user may join.
  // Null for an open invite-code lobby anyone with the code can join.
  invitedUserId: uuid('invited_user_id').references(() => users.id, { onDelete: 'cascade' }),
}, (table) => ({
  invitedIdx: index('lobbies_invited_user_status_idx').on(table.invitedUserId, table.status),
}));

// Phase 1: added server-authoritative move-persistence columns. `moves`
// (the full ChessMove[] history) is the source of truth for reconstructing
// game state server-side — `fen` is a cached fast-read for broadcasting the
// current position, NOT used for reconstruction (see
// docs/MULTIPLAYER_PROGRESS.md: WraparoundChessEngine.fen() never reflects
// wraparound-move board changes, only the initial position + turn flag, so
// FEN cannot round-trip a wraparound game's real position).
export const games = pgTable('games', {
  id: uuid('id').primaryKey().defaultRandom(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  mode: text('mode').notNull(), // 'bot' | 'private' | 'ranked' | 'casual'
  variant: text('variant').notNull().default('unboxed'),
  whitePlayerId: uuid('white_player_id').references(() => users.id),
  blackPlayerId: uuid('black_player_id').references(() => users.id),
  winnerId: uuid('winner_id').references(() => users.id),
  status: text('status').notNull().default('in_progress'), // 'in_progress' | 'completed' | 'abandoned'
  moves: jsonb('moves').notNull().default([]),
  timeControl: text('time_control'), // 'bullet' | 'blitz' | 'rapid' | 'classical', null = untimed
  initialTimeSec: integer('initial_time_sec'),
  incrementSec: integer('increment_sec'),
  whiteTimeMs: integer('white_time_ms'),
  blackTimeMs: integer('black_time_ms'),
  fen: text('fen'), // cached fast-read only, see note above
  turn: text('turn'), // 'white' | 'black'
  lobbyId: uuid('lobby_id').references((): AnyPgColumn => lobbies.id), // Phase 2: FK now that `lobbies` exists
  ratingChangeWhite: integer('rating_change_white'),
  ratingChangeBlack: integer('rating_change_black'),
  lastMoveAt: timestamp('last_move_at', { withTimezone: true }),
  drawOfferedBy: uuid('draw_offered_by').references(() => users.id),
  // Rematch handshake: set by the first player to ask; when the other accepts,
  // the new game's id is written to rematchGameId (once only) and the offer clears.
  rematchOfferedBy: uuid('rematch_offered_by').references(() => users.id),
  rematchGameId: uuid('rematch_game_id').references((): AnyPgColumn => games.id),
  // Phase 4: heartbeat-based abandonment detection (src/lib/server/abandonment.ts).
  // Null means "never seen" (e.g. bot games, or rows created before this
  // column existed) and is deliberately never treated as stale/forfeitable.
  whiteLastSeenAt: timestamp('white_last_seen_at', { withTimezone: true }),
  blackLastSeenAt: timestamp('black_last_seen_at', { withTimezone: true }),
}, (table) => ({
  // Phase 5: supports "all of my in_progress games" (src/lib/server/abandonment.ts's
  // sweepAbandonedGamesForUser), queried as an OR across white/black player id.
  whitePlayerStatusIdx: index('games_white_player_status_idx').on(table.whitePlayerId, table.status),
  blackPlayerStatusIdx: index('games_black_player_status_idx').on(table.blackPlayerId, table.status),
  // Phase 6: supports sweepGloballyAbandonedGames' player-agnostic scan for
  // rows where BOTH sides have gone stale, regardless of who (if anyone) is
  // making the current request.
  globalAbandonIdx: index('games_global_abandon_idx').on(table.status, table.whiteLastSeenAt, table.blackLastSeenAt),
}));

// Phase 3: per-time-control ELO. Rows are created lazily — only when a
// ranked game between two players in a given bucket actually completes
// (see src/lib/server/applyGameResult.ts) — never eagerly at signup, so a
// user with no ranked games in a bucket simply has no row for it.
export const userRatings = pgTable('user_ratings', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  timeControl: text('time_control').notNull(), // 'bullet' | 'blitz' | 'rapid' | 'classical'
  rating: integer('rating').notNull().default(1200),
  peakRating: integer('peak_rating').notNull().default(1200),
  gamesPlayed: integer('games_played').notNull().default(0),
  wins: integer('wins').notNull().default(0),
  losses: integer('losses').notNull().default(0),
  draws: integer('draws').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  userTimeControlIdx: uniqueIndex('user_ratings_user_id_time_control_idx').on(table.userId, table.timeControl),
}));

// Phase 3: two-sided matchmaking pool. A player joining either finds and
// atomically claims an existing 'waiting' row (pairing them immediately) or
// inserts itself as 'waiting' for a future joiner to claim — see
// src/app/api/matchmaking/join/route.ts. No host/joiner distinction, unlike
// `lobbies`, since neither side initiated on the other's behalf.
export const matchmakingQueue = pgTable('matchmaking_queue', {
  id: uuid('id').primaryKey().defaultRandom(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  userId: uuid('user_id').notNull().references(() => users.id),
  queueType: text('queue_type').notNull(), // 'ranked' | 'casual'
  variant: text('variant').notNull().default('unboxed'),
  timeControl: text('time_control').notNull(), // 'bullet' | 'blitz' | 'rapid' | 'classical' — matchmaking has no untimed pool
  initialTimeSec: integer('initial_time_sec').notNull(),
  incrementSec: integer('increment_sec').notNull(),
  ratingSnapshot: integer('rating_snapshot'), // informational only in v1; null for casual/guests
  status: text('status').notNull().default('waiting'), // 'waiting' | 'matched' | 'cancelled' | 'expired'
  matchedGameId: uuid('matched_game_id').references(() => games.id),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  matchedAt: timestamp('matched_at', { withTimezone: true }),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
}, (table) => ({
  // Phase 5: extended with initialTimeSec/incrementSec — multi-preset time
  // controls means pairing must match on the exact preset, not just the
  // bucket (src/lib/timeControls.ts, src/app/api/matchmaking/join/route.ts).
  pairingIdx: index('matchmaking_queue_pairing_idx').on(table.queueType, table.timeControl, table.initialTimeSec, table.incrementSec, table.status, table.createdAt),
}));

// Puzzles: hand-curated seed set (see src/data/puzzles.seed.ts, seeded via
// scripts/seedPuzzles.ts) — not user-submitted or engine-generated in v1.
// `solutionMoves` is the authoritative solution as a full principal
// variation (solver moves + forced opponent replies), replayed move-by-move
// the same way `games.moves` is replayed — there is no cached FEN here to
// fall back on, so the starting position (`startingFen`) plus the move list
// is the only source of truth (see WraparoundChessEngine.fen() note above).
export const puzzles = pgTable('puzzles', {
  id: uuid('id').primaryKey().defaultRandom(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  slug: text('slug').notNull().unique(), // stable id for idempotent reseeding
  startingFen: text('starting_fen').notNull(),
  sideToMove: text('side_to_move').notNull(), // 'white' | 'black' — whose move solves the puzzle
  solutionMoves: jsonb('solution_moves').notNull(), // [{from, to, promotion?}, ...] full PV
  isWraparoundMode: boolean('is_wraparound_mode').notNull().default(true),
  rating: integer('rating').notNull().default(1200), // puzzle difficulty, same Elo scale as userPuzzleRatings
  themes: text('themes').array(),
  active: boolean('active').notNull().default(true), // soft-disable without deleting attempt history
}, (table) => ({
  ratingIdx: index('puzzles_rating_idx').on(table.rating),
  activeIdx: index('puzzles_active_idx').on(table.active),
}));

// Per-user puzzle ELO — same lazy-create pattern as userRatings (see
// src/lib/server/applyPuzzleResult.ts), but a single bucket: puzzles aren't
// time-controlled in v1, so there's no timeControl column to key on.
export const userPuzzleRatings = pgTable('user_puzzle_ratings', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  rating: integer('rating').notNull().default(1200),
  peakRating: integer('peak_rating').notNull().default(1200),
  puzzlesAttempted: integer('puzzles_attempted').notNull().default(0),
  puzzlesSolved: integer('puzzles_solved').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  userIdx: uniqueIndex('user_puzzle_ratings_user_id_idx').on(table.userId),
}));

// One row per (user, puzzle) attempt outcome. The unique index on
// (userId, puzzleId) is what makes rating updates idempotent: a puzzle can
// only ever be "attempted" (rating-affecting) once per user — see the
// attempt route's idempotency check in src/app/api/puzzles/[puzzleId]/attempt.
// Re-solving an already-attempted puzzle is fine for review, it just never
// recomputes ELO a second time.
export const puzzleAttempts = pgTable('puzzle_attempts', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  puzzleId: uuid('puzzle_id').notNull().references(() => puzzles.id, { onDelete: 'cascade' }),
  solved: boolean('solved').notNull(),
  movesPlayed: jsonb('moves_played').notNull().default([]), // display/debugging only, not trusted for verification
  hintsUsed: integer('hints_used').notNull().default(0),
  ratingChange: integer('rating_change'), // null if the rating write failed (mirrors games.rating_change_white)
  source: text('source').notNull(), // 'practice' | 'daily'
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  userPuzzleIdx: uniqueIndex('puzzle_attempts_user_puzzle_idx').on(table.userId, table.puzzleId),
  userCreatedIdx: index('puzzle_attempts_user_created_idx').on(table.userId, table.createdAt),
}));

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type UserSession = typeof userSessions.$inferSelect;
export type NewUserSession = typeof userSessions.$inferInsert;
export type PasswordResetToken = typeof passwordResetTokens.$inferSelect;
export type NewPasswordResetToken = typeof passwordResetTokens.$inferInsert;
export type Lobby = typeof lobbies.$inferSelect;
export type NewLobby = typeof lobbies.$inferInsert;
export type Game = typeof games.$inferSelect;
export type NewGame = typeof games.$inferInsert;
export type UserRating = typeof userRatings.$inferSelect;
export type NewUserRating = typeof userRatings.$inferInsert;
export type MatchmakingQueueEntry = typeof matchmakingQueue.$inferSelect;
export type NewMatchmakingQueueEntry = typeof matchmakingQueue.$inferInsert;
export type Puzzle = typeof puzzles.$inferSelect;
export type NewPuzzle = typeof puzzles.$inferInsert;
export type UserPuzzleRating = typeof userPuzzleRatings.$inferSelect;
export type NewUserPuzzleRating = typeof userPuzzleRatings.$inferInsert;
export type PuzzleAttempt = typeof puzzleAttempts.$inferSelect;
export type NewPuzzleAttempt = typeof puzzleAttempts.$inferInsert;

// Friends. One row per pair of users, whoever asked first; `status` moves
// from 'pending' to 'accepted' when the addressee accepts. Declining,
// cancelling and unfriending all delete the row.
export const friendships = pgTable('friendships', {
  id: uuid('id').primaryKey().defaultRandom(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  requesterId: uuid('requester_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  addresseeId: uuid('addressee_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  status: text('status').notNull().default('pending'), // 'pending' | 'accepted'
  acceptedAt: timestamp('accepted_at', { withTimezone: true }),
}, (table) => ({
  // At most one row per pair, in either direction.
  pairIdx: uniqueIndex('friendships_pair_idx').on(
    sql`least(${table.requesterId}, ${table.addresseeId})`,
    sql`greatest(${table.requesterId}, ${table.addresseeId})`
  ),
  requesterIdx: index('friendships_requester_idx').on(table.requesterId),
  addresseeIdx: index('friendships_addressee_idx').on(table.addresseeId),
}));

// In-game chat between the two players of a game. Read and written only
// through /api/games/[gameId]/chat (service role, player-checked) and
// deliberately not added to the Realtime publication: the browser client
// uses the publishable key, so Realtime couldn't limit who reads them.
export const gameMessages = pgTable('game_messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  gameId: uuid('game_id').notNull().references(() => games.id, { onDelete: 'cascade' }),
  senderId: uuid('sender_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
}, (table) => ({
  gameCreatedIdx: index('game_messages_game_created_idx').on(table.gameId, table.createdAt),
}));
