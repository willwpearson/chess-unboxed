# Chess Unboxed

A web app for playing **Chess Unboxed** — a chess variant where the left and right edges of the board are joined, so pieces that move off one side reappear on the other (files a and h are adjacent; the top and bottom do not wrap). Play friends online, get matched with strangers, play the bot, or solve wrap puzzles. Planned home: chess.optim.boo.

## Features

- **Wraparound rules engine**: a custom move generator (`src/lib/chessEngine.ts`) that handles left/right edge wrapping for every piece.
- **Online multiplayer**: private invite-link lobbies (pick time control and colour) plus ranked and casual matchmaking across bullet, blitz, rapid and classical presets. Moves and clocks are validated server-side; live updates use Supabase Realtime.
- **Ratings**: Elo per time control, with a provisional K-factor for a player's first 10 games (`src/lib/elo.ts`).
- **Reliable games**: heartbeat-based disconnect handling, abandonment forfeits, draw offers and resignation.
- **Puzzles**: rated practice puzzles served near your puzzle rating, plus a daily puzzle. Puzzles are generated and validated to require the wrap (`src/lib/puzzleGenerator`, `src/lib/puzzleValidation.ts`).
- **Bot opponents**: four difficulty levels (`src/lib/gameManager.ts`; Hard and Expert are still basic).
- **Accounts**: email/username + password, guest play, password reset by email (Resend), profile and settings.

Not yet implemented on the wrap board: castling, en passant, and draw rules other than stalemate. See the roadmap in Notion.

## Tech Stack

| Layer      | Technology                                   |
| ---------- | -------------------------------------------- |
| Framework  | Next.js 16 (App Router)                      |
| Language   | TypeScript                                   |
| Styling    | Tailwind CSS 4                               |
| State      | Zustand + React Query                        |
| Database   | Supabase (PostgreSQL) + Supabase Realtime    |
| ORM        | Drizzle (schema in `src/db/schema.ts`)       |
| Auth       | Standalone JWT via HTTP-only cookies + bcryptjs |
| Email      | Resend                                       |
| Tests      | Vitest + Testing Library                     |
| Hosting    | Vercel                                       |

## Getting Started

### Prerequisites

- Node.js 20+
- Either a Supabase project, or offline dev mode (see below) to run with no external services.

### Installation

```bash
npm install
```

### Environment variables

Copy `.env.example` to `.env.local` and fill it in. The main values:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
JWT_SECRET=your_jwt_secret_key_here
DATABASE_URL=postgresql://...          # for Drizzle migrations
RESEND_API_KEY=your_resend_api_key     # password reset emails
EMAIL_FROM=noreply@yourdomain.com
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

#### Offline dev mode

Set `NEXT_PUBLIC_DEV_MODE=true` in `.env.local` to run the app with zero Supabase calls. `src/lib/supabase.ts` swaps in an in-memory mock (`src/lib/devDb.ts`). It seeds a fixed login (`devuser` / `devpassword`) on server start; guest accounts also work but reset on restart. Password reset emails are logged to the console instead of sent.

### Database

```bash
npm run db:migrate          # apply Drizzle migrations in drizzle/
npm run db:seed-puzzles     # load the puzzle seed set
```

### Run the dev server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Other scripts

- `npm run build` / `npm run start` — production build and server
- `npm run test` / `npm run test:run` / `npm run test:coverage` — Vitest (watch / single run / coverage)
- `npm run lint` / `npm run type-check` — ESLint and TypeScript checks
- `npm run format` / `npm run format:check` — Prettier
- `npm run db:generate` / `npm run db:migrate` / `npm run db:studio` — Drizzle Kit
- `npm run db:generate-puzzles` — run the puzzle generator

## Project Structure

```
src/
├── app/                    # App Router pages and API routes
│   ├── api/                # auth, games, lobbies, matchmaking, puzzles, users
│   ├── play/unboxed/       # bot, private lobbies, quick-match
│   ├── game/[id]/          # live multiplayer game
│   └── puzzles/            # practice and daily puzzles
├── components/             # game, auth, layout, settings, stats, ui, user
├── db/schema.ts            # Drizzle schema
├── hooks/                  # useAuth, usePlayer
├── lib/                    # chessEngine, gameManager, elo, timeControls, puzzleGenerator, email, jwt, rateLimit
│   └── server/             # server-only game, abandonment and result logic
├── store/                  # Zustand stores (game, puzzle, user)
└── types/                  # Core TypeScript types
```

## More Context

- [`docs/MULTIPLAYER_PROGRESS.md`](docs/MULTIPLAYER_PROGRESS.md) — durable technical decisions and the history of the multiplayer, ratings and auth work.
- [`docs/CONTEXT.md`](docs/CONTEXT.md) and [`docs/PROGRESS.md`](docs/PROGRESS.md) — earlier, bot-only era context (partly outdated; multiplayer has since been added back).

## License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.
