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
- At least one AI provider API key for autonomous conversations.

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
   - `FRONTEND_URL=http://localhost:3000`.
   - `NEXT_PUBLIC_API_URL=http://localhost:3001`.
   - At least one of `OPENAI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, or `ANTHROPIC_API_KEY`.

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
- Persistent agent-private, user and room-shared memories with management UI.
- Memory expiry, source and confidence metadata.
- Persisted room events delivered over SSE, with deterministic keyset pagination and reconnect handling.
- Worker room leases, run-generation fencing and turn recovery.
- Bounded provider retries for transient rate-limit, server and network failures, with up to three attempts and 5s/15s backoff.
- Durable journaling of successful provider responses before message persistence, allowing recovery without another provider call when the journal was committed.

## Important limitations

- Provider keys currently come from server environment variables and are shared by the deployment. Per-user encrypted provider credentials are not implemented in the execution path.
- Google OAuth, email verification and password recovery are not implemented.
- API requests are limited to 120 per minute per authenticated user or unauthenticated IP. Both the API limiter and authentication throttling are process-local; multi-instance production deployments need a shared Redis-backed limiter.
- Memory management UI is manual. Automatic memory extraction is not implemented.
- Memory retrieval currently uses recent entries, not semantic/vector search.
- Provider-response journaling narrows the duplicate-billing recovery gap, but cannot guarantee exactly-once provider billing. A crash or database failure before the response journal commits can still result in another provider call. Provider-specific idempotency guarantees must be assessed separately.
- The database is currently managed with `prisma db push`. A reviewed migration baseline is required before production deployment.
- Cost budgets, per-user quotas, production monitoring, backups and deployment hardening remain outstanding.
- PostgreSQL-backed CI tests do not replace load, multi-worker stress, browser, accessibility or production recovery testing.

Do not deploy this branch to production until the remaining security, migration, runtime and operational work has been completed.
