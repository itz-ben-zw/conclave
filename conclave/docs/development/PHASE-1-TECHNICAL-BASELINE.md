# Conclave Phase 1 Technical Baseline

**Status:** Phase 1 audit complete  
**Audited branch:** main  
**Audited commit:** 3ece1ac7d24139154e80ca23de62f7208750d11a  
**Audit type:** Source and repository-configuration inspection  
**Code changes during audit:** None. This document records findings only.

## 1. Executive assessment

Conclave has a credible foundation for a multi-agent collaboration product. The architecture should be retained:

- Next.js 15 / React 19 web application.
- Fastify 5 TypeScript API.
- Separate Node.js orchestration worker.
- PostgreSQL with Prisma.
- Persisted room events delivered through Server-Sent Events (SSE).
- Provider adapters for OpenAI, Gemini and Anthropic.
- PostgreSQL-backed sessions and owner-scoped room, agent and memory routes.
- Round-robin autonomous scheduling with worker leases, bounded retries and transactional turn persistence.

The repository README correctly describes the project as active development and not production-ready.

**Overall verdict: suitable for continued MVP development; not ready for production deployment.**

The most urgent risks are realtime event delivery correctness, the provider-response-to-database durability gap, concurrency-safe autonomous state transitions, and the absence of PostgreSQL-backed worker/SSE stress tests.

This audit is not a penetration test, runtime test run, load test, browser test or independent provider contract verification. Findings are based on source/configuration inspection unless explicitly identified otherwise.

## 2. Architecture and implementation inventory

| Area | Current implementation | Assessment |
|---|---|---|
| Web | Next.js 15, React 19, Tailwind CSS 4 | Implemented; UX states and responsive behavior need work |
| API | Fastify 5, TypeScript, Zod | Implemented |
| Authentication | Email/password, scrypt, PostgreSQL sessions | Implemented; account lifecycle features incomplete |
| Authorization | Owner-scoped room, agent and memory queries | Generally sound in inspected routes; centralization and broader tests needed |
| Database | PostgreSQL, Prisma 5 | Implemented; migration baseline missing |
| Rooms | CRUD and room configuration | Implemented |
| Agents | CRUD, provider/model configuration, room membership | Implemented; active-agent limit has a concurrency race |
| Messages | Human and agent messages, persisted history | Implemented |
| Autonomous runs | Start/pause/resume/stop, round-robin worker | Implemented with concurrency and recovery gaps |
| Providers | OpenAI, Gemini, Anthropic | Implemented; Ollama not implemented |
| Realtime | Persisted RoomEvent records and SSE polling | Implemented; delivery correctness defects identified |
| Memory | Agent-private, user and room memory CRUD | Manual persistence implemented; automated extraction and semantic retrieval absent |
| CI | PostgreSQL service, Prisma schema push, DB smoke test, API integration tests, unit tests and builds | Useful baseline; does not exercise identified realtime/worker concurrency cases |

## 3. Phase 1.1: API routes, validation and authorization

### Positive findings

- Protected route handlers check for an authenticated session.
- Inspected room and message queries scope private resources to the authenticated owner.
- Agent operations verify agent ownership.
- Memory routes check ownership through the associated user, room or agent.
- Private rooms return not-found behavior to other users in inspected paths.
- Session cookies are HTTP-only.
- Session tokens are hashed before database storage.
- Passwords use salted scrypt hashing.
- Zod validation is integrated with Fastify.
- Message and corresponding room-event creation occur in a transaction.
- Room deletion is owner-scoped and database relations use cascading deletion.

### Findings

| ID | Finding | Priority |
|---|---|---|
| API-01 | Authentication throttling uses process-local state; it does not coordinate across API replicas. | High |
| API-02 | General API rate limiting is process-local for the same reason. | High |
| API-03 | Some handlers use any for session or frontend state types, weakening type guarantees. | Medium |
| API-04 | Email verification is not implemented. | Medium |
| API-05 | Password recovery is not implemented. | Medium |
| API-06 | OAuth sign-in is not implemented. | Medium |
| API-07 | Authorization checks are repeated in route handlers rather than consistently expressed through shared helpers/hooks. | Medium |
| API-08 | Concurrent autonomous start requests can race between read and create/update. A unique room-run constraint limits duplicate rows but does not provide a clean atomic transition. | High |
| API-09 | Active-agent count and membership insertion are separate operations, so concurrent additions can exceed the configured limit. | High |
| API-10 | SSE event pagination can skip events when more than 500 events are pending. | Critical |
| API-11 | User memory settings endpoint returns HTTP 501. | Medium |
| API-12 | An in-flight provider request is not cancelled when a worker loses its lease. | Medium |
| API-13 | Route parameter validation is inconsistent; malformed IDs can reach Prisma and potentially become 500 responses instead of deliberate client errors. | Medium |

Dedicated integration tests were not found for agent CRUD/ownership edge cases, memory CRUD/ownership edge cases, concurrent autonomous starts, concurrent active-agent additions, SSE overflow/reconnect behavior, invalid route parameters, or simultaneous pause/resume/stop transitions.

The known inspected test inventory contained 44 test cases across authentication, room ownership, API bootstrap/rate limiting, orchestration and provider adapters. This is a count of identified tests, not a coverage report or fresh test execution.

## 4. Phase 1.2: Worker recovery and orchestration

### Existing protections

The worker:
- Uses a unique process worker ID.
- Polls running room runs.
- Acquires a 30-second database lease using a conditional update.
- Renews the lease every 10 seconds.
- Releases the lease after a cycle.
- Handles SIGTERM and SIGINT.
- Uses bounded provider retries: up to three attempts with 5-second and 15-second delays.
- Persists turn output, run state and room event in a database transaction.
- Uses turn idempotency keys to prevent duplicate persisted messages.
- Checks lease ownership and execution-generation fields before committing.

The 19 inspected orchestration tests cover round-robin scheduling, retry behavior, lease loss, stale execution fencing, persistence reconciliation and related cases.

### Findings

| ID | Finding | Priority |
|---|---|---|
| WORK-01 | If a provider returns successfully but the database commit fails or the worker crashes before persistence, the next attempt can call the provider again. This can cause duplicate provider billing. | Critical |
| WORK-02 | OpenAI receives a provider idempotency key. Gemini and Anthropic adapters do not currently send the supplied key. | High |
| WORK-03 | If there are no enabled agents, the orchestrator returns without completing, pausing or failing the run. The worker can poll the still-running room indefinitely. | High |
| WORK-04 | Autonomous state transitions use read-then-write patterns that can race under simultaneous control requests. | High |
| WORK-05 | Existing orchestrator tests use a mock Prisma implementation and do not establish real PostgreSQL lock/transaction behavior under contention. | High |
| WORK-06 | Provider calls are not aborted after lease loss. | Medium |
| WORK-07 | The worker polls rooms whose retry nextAttemptAt is still in the future. | Medium |
| WORK-08 | Shutdown has no explicit deadline or provider cancellation policy; a long-running request can delay process exit. | Medium |

The lease and idempotency mechanisms are valuable and should be preserved. Database idempotency prevents duplicate persisted messages; it does not guarantee exactly-once execution or exactly-once billing at an external provider.

A durable provider-attempt/recovery design is needed. Provider-specific idempotency guarantees must be verified individually rather than assumed.

## 5. Phase 1.3: Realtime events and SSE

### Existing event flow

1. API operations create a RoomEvent, usually in the same transaction as the underlying message or state change.
2. The room page opens an authenticated browser EventSource connection.
3. The API polls persisted room events once per second.
4. Events are emitted as default SSE messages with an event ID and JSON data.
5. The frontend responds to each event by reloading room messages, room status and room memories.

Persisting events before delivery is a sound architectural choice. It allows clients to reconnect against server-side event history rather than relying on transient in-memory broadcasts.

### Findings

| ID | Finding | Priority |
|---|---|---|
| SSE-01 | The API fetches at most 500 events per poll, then advances its time cursor to the query start time. If more than 500 events match, unreturned events can be skipped permanently by that connection. | Critical |
| SSE-02 | Reconnection uses a timestamp cursor with a one-second overlap and an in-memory set of sent IDs. This can replay older events after reconnect; the set is not durable across connections. | High |
| SSE-03 | If the supplied Last-Event-ID is invalid or not found in the room, the connection falls back to the current time rather than reporting/resetting the cursor explicitly. Older events may not be replayed. | Medium |
| SSE-04 | The server does not check the return value of response.write or implement backpressure handling for slow subscribers. | Medium |
| SSE-05 | The frontend reloads the full room, status and memory data on every SSE event rather than applying event-specific updates. This multiplies API traffic as event volume and subscriber count grow. | Medium |
| SSE-06 | Human message submission appends the HTTP response to local state while the corresponding SSE event independently triggers a room reload. Depending on response timing, the same message can temporarily appear twice. | Medium |
| SSE-07 | The EventSource connection has no explicit UI connection state or visible recovery/error state. Native EventSource reconnection exists, but the product does not expose connection health. | Medium |
| SSE-08 | No dedicated SSE integration or browser tests were found in the inspected paths. | High |

### Required direction

Replace the timestamp-plus-overlap cursor with a stable, ordered event cursor. A robust approach is a monotonically ordered event sequence per room, or another database-backed cursor with a deterministic tie-breaker and keyset pagination.

The server should:
- Fetch pages until the backlog is drained, without advancing beyond undelivered events.
- Make replay and duplicate behavior explicit.
- Handle invalid or expired cursors deliberately.
- Respect response backpressure and connection cleanup.
- Bound retention and define what happens when a client's cursor is older than retained history.

The frontend should:
- Handle event types deliberately.
- Avoid full data reloads for every event where an incremental update is possible.
- De-duplicate messages by stable message ID.
- Expose reconnecting/disconnected state.
- Keep an initial history fetch and SSE subscription race-safe.

## 6. Phase 1.4: Frontend and user experience

### Positive findings

- The frontend uses Next.js App Router and React.
- Existing pages cover rooms, agents and memory management.
- The room page includes agent management, memory controls, human messaging and autonomous controls.
- Forms use labels in several key areas.
- Some controls have disabled/loading states.
- Errors are surfaced in parts of the agent and memory workflows.
- The frontend uses semantic elements and Tailwind utility classes.
- The room interface has distinct human/agent message alignment and visual treatment.

### Findings

| ID | Finding | Priority |
|---|---|---|
| UI-01 | Home and room pages use any for important state collections and API data. | Medium |
| UI-02 | Home page room navigation uses window.location.href despite Next.js routing being available. | Low |
| UI-03 | Home page, room actions and several form operations log errors to console without user-visible feedback. | High |
| UI-04 | Room page lacks clear loading, connection, empty-history and error states for several data flows. | High |
| UI-05 | Autonomous controls are not consistently disabled according to current room state, and action failures are not presented clearly. | Medium |
| UI-06 | Human and agent messages are visually differentiated by color/alignment; accessibility should not rely on color alone. Text labels are present, which is positive. | Low |
| UI-07 | No reduced-motion policy is present in the inspected global stylesheet. | Low |
| UI-08 | No UI-specific test suite or Playwright browser validation was found in the inspected app configuration. | High |
| UI-09 | Responsive utility classes exist, but actual viewport behavior at mobile, tablet and desktop widths has not been verified. | Medium |
| UI-10 | Accessibility has not been established through automated checks or keyboard/screen-reader testing. | Medium |

Browser verification was not performed for 360–390px mobile, 768px tablet, 1280px/1440px desktop, keyboard-only navigation, screen-reader behavior, reduced-motion behavior or real SSE disconnect/reconnect behavior. These are verification gaps, not claims that every corresponding UI behavior is broken.

## 7. Phase 1.5: Engineering infrastructure and delivery

### Positive findings

The repository has a pnpm workspace, shared TypeScript configuration, Prisma client generation, a PostgreSQL-backed CI service, a database schema application step, a database model/relation smoke test, API authentication integration tests, unit test execution and application build steps.

The CI workflow uses Node.js 22 and pnpm 9.15.0. It provisions disposable PostgreSQL, applies the current Prisma schema, runs API integration tests, runs unit tests and builds the applications.

### Findings

| ID | Finding | Priority |
|---|---|---|
| INFRA-01 | The database is managed using prisma db push; a reviewed, versioned migration baseline is needed before production. | Critical |
| INFRA-02 | API and worker lint scripts are placeholders that print a message rather than linting code. | Medium |
| INFRA-03 | No Playwright/E2E browser suite is configured in the inspected web package. | High |
| INFRA-04 | CI does not currently prove SSE replay correctness, worker multi-process contention or autonomous transition races. | High |
| INFRA-05 | No production monitoring, alerting, backup/restore validation or operational runbook was established by this audit. | High |
| INFRA-06 | Shared provider environment keys are used by the worker; per-user encrypted provider credentials are not implemented in the execution path. | High |
| INFRA-07 | Per-user quotas, hard cost budgets and provider spend enforcement are not implemented. | High |
| INFRA-08 | Ollama is not implemented in the provider set despite being a longer-term architecture target. | Medium |

The README already documents several of these limitations. Their presence in documentation is good; it does not make the missing controls implemented.

## 8. Consolidated priority register

### P0: Resolve before production

1. SSE-01: Prevent event loss during high-volume pagination.
2. WORK-01: Design durable provider-response recovery to reduce duplicate provider execution/billing.
3. INFRA-01: Establish and test a reviewed Prisma migration baseline.
4. Add production-grade observability, backup/restore procedures and deployment controls before launch.

### P1: Resolve before a dependable public MVP

1. WORK-03: Define and enforce the empty-agent room policy.
2. WORK-04 / API-08: Make autonomous state transitions atomic.
3. API-09: Enforce active-agent limits under concurrent writes.
4. WORK-05 / SSE-08 / INFRA-04: Add real PostgreSQL concurrency and SSE integration tests.
5. SSE-02 / SSE-03: Replace timestamp overlap reconnection with stable cursor semantics.
6. UI-03 / UI-04: Complete user-visible error, loading, empty and connection states.
7. INFRA-03 / UI-08: Add Playwright browser smoke tests.
8. INFRA-06 / INFRA-07: Decide provider credential ownership, quotas and cost limits.

### P2: Improve maintainability and scale

1. Shared authorization and route-parameter validation helpers.
2. Redis-backed distributed rate limiting.
3. Provider cancellation and bounded graceful shutdown.
4. Retry-aware worker scheduling.
5. Typed frontend API models and removal of any.
6. SSE backpressure, retention and subscriber load handling.
7. Accessibility automation and reduced-motion support.
8. Ollama provider adapter.

## 9. Recommended implementation sequence

The next development phase should be implementation, not another broad redesign.

### Phase 2A: Correctness and data integrity
1. Stable SSE event sequence/cursor and lossless keyset pagination.
2. Atomic autonomous state transitions.
3. Empty-agent run policy.
4. Active-agent limit enforcement under concurrency.
5. Provider attempt/recovery state model and provider-specific idempotency review.

### Phase 2B: Verification
1. PostgreSQL tests for two workers racing on one room.
2. PostgreSQL tests for concurrent start/pause/resume/stop.
3. PostgreSQL tests for active-agent limit races.
4. SSE backlog, reconnect, invalid cursor and duplicate-delivery tests.
5. Provider crash-window/recovery tests using deterministic fakes.
6. CI execution of the new integration tests.

### Phase 2C: Product reliability
1. Frontend typed API models.
2. User-visible loading/error/empty/connection states.
3. Message de-duplication and event-specific updates.
4. Playwright smoke tests and viewport checks.
5. Accessibility and reduced-motion pass.

### Phase 2D: Production preparation
1. Prisma migration baseline.
2. Shared rate limiter.
3. Provider credentials and cost controls.
4. Monitoring, logs, alerting and operational runbooks.
5. Backup/restore rehearsal and deployment hardening.

## 10. Explicitly unverified

The following must not be represented as passing:
- A fresh local pnpm test run.
- A fresh local pnpm build run.
- A fresh CI run against the current audited commit.
- Real PostgreSQL multi-worker race tests.
- Browser rendering and responsive checks.
- Accessibility checks.
- Provider live API behavior or idempotency guarantees.
- Production deployment, monitoring and recovery behavior.

The previously reported successful CI run was on the toolkit pull request head commit, not a fresh verification of every item in this audit against the current main commit.

## 11. Phase 1 exit decision

**Phase 1 is complete as an audit and baseline deliverable.**

The architecture is worth continuing with. The repository does not need a wholesale rewrite. The next phase should address the P0/P1 correctness findings in small, testable changes, with PostgreSQL-backed tests before relying on concurrency claims.

**Recommended immediate starting point:** Phase 2A, beginning with stable SSE event cursors and atomic autonomous state transitions. These address correctness defects that can cause silent event loss or conflicting room state.
