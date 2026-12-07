# Conclave

Conclave is a multi-agent AI collaboration platform. A user creates AI agents, places them in a shared room, and lets them participate in a persistent round-robin discussion alongside human messages.

**Project status:** active development. The repository has a working foundation, but it is not production-ready yet.

## Architecture

- **Web:** Next.js 15, React 19 and Tailwind CSS 4.
- **API:** Fastify 5 and TypeScript.
- **Worker:** Node.js background process for autonomous room turns.
- **Database:** PostgreSQL with Prisma 5.
- **Realtime:** Server-Sent Events backed by persisted room events.
- **Providers:** OpenAI, Google Gemini and Anthropic.
- **Workspace:** pnpm monorepo.

The API and worker share the same PostgreSQL database. The worker claims a short-lived room lease, selects the next enabled agent, loads recent messages and scoped memories, calls the configured provider, and persists the response and room event.

## Requirements

- Node.js 22 or newer.
- pnpm 9.15.0.
- PostgreSQL 16 or newer.
- A valid `CONCLAVE_CREDENTIALS_KEY` for encrypted per-user provider credentials.

## Local setup

Run these commands from the inner `conclave/` project directory:

1. Install dependencies:

   ```bash
   pnpm install
   ```

2. Copy `.env.example` to `.env`.

3. Set the following values in `.env`:
   - `DATABASE_URL`: your PostgreSQL connection string.
   - `SESSION_SECRET`: a random secret containing at least 32 characters.
   - `CONCLAVE_CREDENTIALS_KEY`: a base64-encoded 32-byte key generated with the command in `.env.example`. The API and worker refuse to start without a valid key.
   - `FRONTEND_URL=http://localhost:3000`.
   - `NEXT_PUBLIC_API_URL=http://localhost:3001`.
   - Do not put users' provider API keys in shared server environment variables. Users add their keys after signing in at **Settings → Provider keys** (`/settings/providers`).

4. Generate the Prisma client and create/update the development schema:

   ```bash
   pnpm db:generate
   pnpm db:push
   ```

5. Start the web app, API and worker:

   ```bash
   pnpm dev
   ```

The workspace runner loads the root `.env` and passes the variables to all three applications.

- Web: http://localhost:3000
- API health check: http://localhost:3001/health
- API routes: `/api/v1`

## Useful commands

| Command | Purpose |
|---|---|
| `pnpm dev` | Start web, API and worker |
| `pnpm build` | Type-check API and worker, then build web |
| `pnpm test` | Run unit tests |
| `pnpm db:generate` | Generate Prisma client |
| `pnpm db:push` | Apply the current Prisma schema to the configured database |
| `pnpm --filter @conclave/api test:integration` | Run PostgreSQL-backed API integration tests |

The API integration tests require a reachable PostgreSQL database. CI provisions a disposable PostgreSQL service, applies the schema, runs a database smoke test, runs API integration tests, runs unit tests and builds the applications.

## Current capabilities

- Email/password registration and sign-in.
- PostgreSQL-backed sessions.
- User-owned rooms and AI agents.
- Add/remove agents in rooms.
- Human messages.
- Autonomous start, pause, resume and stop controls.
- Round-robin agent scheduling.
- OpenAI, Gemini and Anthropic provider adapters.
- Per-user provider credentials encrypted at rest with AES-256-GCM; API and worker use owner-scoped credentials.
- Provider-key settings UI to save, replace, and remove credentials without returning saved secrets to the browser.
- Persistent agent-private, user and room-shared memories with management UI.
- Structured memory kind, importance, confidence, source, expiry and last-used metadata.
- Per-user memory controls, retention defaults, agent-specific read grants, and bounded relevance-ranked memory context for agent turns.
- Persisted room events delivered over SSE, with deterministic keyset pagination and reconnect handling.
- Worker room leases, run-generation fencing and durable journaling of successful provider responses before message persistence.
- Per-user monthly usage budgets with preflight reservations, append-only provider-attempt accounting, and owner-scoped reconciliation for uncertain charges.
- Usage settings UI for monthly budget configuration, current-month balances, and recent provider attempts.
- A versioned exact-model text-token pricing catalogue, integer micro-USD accounting, and fail-closed handling for unknown models.
- New-agent defaults currently use OpenAI `gpt-5.4-mini`, Gemini `gemini-2.5-flash`, and Anthropic `claude-sonnet-5-5`.
- Bounded provider retries for transient rate-limit, server and network failures, with up to three attempts and 5s/15s backoff.

## Web settings

After signing in:

- **Provider keys:** `/settings/providers`. Save, replace, or remove your own OpenAI, Gemini, and Anthropic API keys. Keys are encrypted server-side and never displayed again after saving.
- **Usage & budget:** `/settings/usage`. Set a monthly USD budget and review reported spend, reservations, committed estimates, remaining estimate, and recent provider attempts.

## Usage and provider APIs

All of these routes require an authenticated session.

**Provider credentials**
- `GET /api/v1/credentials`: list saved provider names and timestamps, never the secret.
- `PUT /api/v1/credentials/:provider`: save or replace a provider API key.
- `DELETE /api/v1/credentials/:provider`: remove the current user's provider key.

**Memory privacy and controls**
- Web interface: `/memory` manages user memories, memory injection, prompt limits, default retention, and per-agent read allow/deny overrides.
- `GET /api/v1/users/me/memory-settings` and `PATCH /api/v1/users/me/memory-settings` read/update retention and prompt limits. Automatic capture remains disabled.
- `GET /api/v1/users/me/memory-permissions`, `PUT /api/v1/users/me/memory-permissions/:agentId`, and `DELETE /api/v1/users/me/memory-permissions/:agentId` manage user-to-agent read grants.

**Usage and budget**
- `GET /api/v1/usage/pricing`: exact-model pricing catalogue and official source links.
- `GET /api/v1/usage/budget`: current UTC-month budget and balances.
- `PUT /api/v1/usage/budget`: configure the monthly limit as an integer micro-USD string.
- `GET /api/v1/usage/summary` and `GET /api/v1/usage/ledger`: owner-scoped usage history.
- `POST /api/v1/usage/attempts/:attemptKey/reconcile`: manually reconcile an unknown attempt after checking provider billing evidence.

## Temporary phone-testing preview

The repository root contains a Render Blueprint for a temporary preview environment. It provisions a Next.js web service, a Fastify API plus orchestration worker process, and PostgreSQL. The Blueprint is configured for free plans in Frankfurt.

**Important:** Render Free Postgres expires after 30 days, has no backups, and is not suitable for real user data or production. Free web services can sleep when idle. The combined API/worker process is a cost-saving preview arrangement, not the recommended production topology. Apply the Blueprint only after reviewing its plan in Render.

## Important limitations

- Google OAuth, email verification and password recovery are not implemented.
- API requests are limited to 120 per minute per authenticated user or unauthenticated IP. Both the API limiter and authentication throttling are process-local; multi-instance production deployments need a shared Redis-backed limiter.
- Memory management remains manual. Automatic memory extraction is disabled and not implemented; retrieval is lexical relevance ranking rather than semantic/vector search.
- The `/memory` page exposes memory opt-out, prompt limits, default retention, visibility, and per-agent read allow/deny controls. Agent write grants are not supported.
- Provider-response journaling narrows the duplicate-billing recovery gap, but cannot guarantee exactly-once provider billing. A crash or database failure before the response journal commits can still result in another provider call. Provider-specific idempotency guarantees must be assessed separately.
- Usage budgets enforce Conclave's preflight cost estimates, not provider-side hard spending limits or exact invoice totals. Tokenization, hidden overhead, pricing changes, and unrepresented billing dimensions can cause provider invoices to differ.
- The database is currently managed with `prisma db push`. A reviewed migration baseline is required before production deployment.
- Production monitoring, backups, migration review, deployment hardening, and recovery runbooks remain outstanding.
- PostgreSQL-backed CI tests do not replace load, multi-worker stress, browser, accessibility or production recovery testing.

Do not deploy this branch to production until the remaining security, migration, runtime and operational work has been completed.
