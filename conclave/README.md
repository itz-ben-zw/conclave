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
   - Configure provider API keys per user through the authenticated credentials API. Do not put provider keys in shared server environment variables.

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
| `pnpm --filter @conclave/api test:integration` | Run PostgreSQL-backed authentication and tenant-isolation tests |

The API integration tests require a reachable PostgreSQL database. CI provisions a disposable PostgreSQL service, applies the schema, runs a database smoke test, runs authentication and cross-user tenant-isolation tests, then runs the unit tests and builds.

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
- Persistent agent-private, user and room-shared memories with management UI.
- Memory expiry, source and confidence metadata.
- Persisted room events delivered over SSE.
- Worker room leases and turn recovery.
- Per-user monthly usage budgets with preflight reservations, append-only provider-attempt accounting, and owner-scoped reconciliation for uncertain charges.
- Versioned standard text-token pricing estimates with integer micro-USD accounting; unknown models and unsupported billing modes fail closed.
- Bounded provider retries for transient rate-limit, server and network failures, with up to three attempts and 5s/15s backoff.

## Important limitations

- Google OAuth, email verification and password recovery are not implemented.
- API requests are limited to 120 per minute per authenticated user or unauthenticated IP. Both the API limiter and authentication throttling are process-local; multi-instance production deployments need a shared Redis-backed limiter.
- Memory management UI is manual. Automatic memory extraction and semantic/vector search are not implemented.
- Existing memory retrieval is still based on recent records rather than relevance ranking; memory permission records and memory settings are not yet fully enforced.
- Transient provider failures are retried up to three times with 5s and 15s backoff. Authentication/configuration errors fail immediately.
- The worker persists each completed turn transactionally, but an external provider call can be repeated if a worker crashes after the provider responds and before the database transaction commits.
- The database is currently managed with `prisma db push`. A reviewed migration baseline is required before production deployment.
- Usage budgets enforce Conclave's preflight estimates, not provider-side billing limits or exact invoice amounts. Tokenization and unrepresented billing dimensions can cause provider invoices to differ.
- Per-user quotas beyond the monthly AI usage budget, production monitoring, backups, reviewed database migrations and deployment hardening remain outstanding.

Do not deploy this branch to production until the remaining security, migration, runtime and operational work has been completed.
