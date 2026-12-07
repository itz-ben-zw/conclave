# Conclave: AI Agent Handover

> **Purpose:** Read this file when another AI model, coding agent, or developer takes over Conclave after a context limit or a change of assistant. It is a continuity brief, not a substitute for inspecting the current repository.

**Last inspected:** 2026-12-07  
**Repository:** https://github.com/itz-ben-zw/conclave  
**Default branch:** `main`  
**Application HEAD at this update:** `d435f3aa5a85ab3a029f5d75cf0b0857fc8effd9`  
**Latest application merge:** `d435f3aa5a85ab3a029f5d75cf0b0857fc8effd9`  
**Project status:** Active development; repository is public; not production-ready. Apple-inspired chat-first UI work is in draft PR #22.

---

## 1. What Conclave is

Conclave is a multi-agent AI collaboration platform. A person creates AI agents, puts multiple agents into a shared room, and participates in a persistent discussion alongside them. Agents can use different model providers, while the room maintains a shared conversation, turn order, and scoped memories.

The product is intended to be a collaboration environment, not a single chatbot with a model picker. Preserve the idea of humans and multiple AI agents participating in one shared room.

The current foundation supports:
- Email/password accounts and PostgreSQL-backed sessions.
- User-owned rooms and AI agents.
- Human messages and persisted conversation history.
- Autonomous room discussions with round-robin agent scheduling.
- OpenAI, Google Gemini, and Anthropic provider adapters.
- Per-user provider API keys encrypted at rest, with a provider-key settings screen.
- Per-user monthly usage budgets, provider-attempt ledger, and usage settings screen.
- Agent-private, user, and room-shared memory records with structured metadata.
- Per-user memory controls, per-agent read grants/denials, and bounded lexical relevance-ranked memory context.
- A user-facing `/memory` page for memory opt-out, prompt limits, default retention, visibility, and read permissions.
- Persisted room events delivered to the browser over Server-Sent Events (SSE).
- A separate worker process for autonomous turns.

Do not describe the application as production-ready.

## 2. Repository layout and where to work

The GitHub repository root is a thin wrapper. **The actual application and pnpm workspace are inside `conclave/`.** Run project commands from that inner directory.

Important paths:

| Path | Purpose |
|---|---|
| `README.md` | Root entry point |
| `handover.md` | This handover document |
| `conclave/README.md` | Application setup, architecture, scripts, capabilities, limitations |
| `conclave/AGENTS.md` | Mandatory coding, security, testing, and delivery instructions |
| `conclave/DESIGN.md` | Product design and accessibility contract |
| `conclave/CLAUDE.md` | Claude Code imports and skill discovery |
| `conclave/.agents/skills/` | Canonical agent skills |
| `conclave/apps/web/` | Next.js web application |
| `conclave/apps/api/` | Fastify API and API tests |
| `conclave/apps/worker/` | Autonomous room orchestration worker |
| `conclave/packages/db/` | Prisma schema and database package |
| `conclave/packages/shared/` | Shared schemas, types, provider adapters, and utilities |
| `conclave/docs/development/` | Engineering notes and technical audit |

Before coding, read `conclave/AGENTS.md`, `conclave/README.md`, and the relevant parts of `conclave/DESIGN.md`. For frontend work, follow the design contract and inspect the existing UI before changing it. The canonical skills live in `.agents/skills/`; do not edit generated Claude skill copies as the source of truth.

## 3. Stack and runtime shape

- **Web:** Next.js 15, React 19, Tailwind CSS 4.
- **API:** Fastify 5 and TypeScript.
- **Worker:** Node.js background process.
- **Database:** PostgreSQL with Prisma 5.
- **Workspace:** pnpm monorepo, with Turborepo scripts.
- **Realtime:** persisted room events streamed over SSE.
- **AI providers on main:** OpenAI, Gemini, Anthropic.

The API and worker share the PostgreSQL database. The API handles authentication, room/agent/message/memory routes, and event streaming. The worker claims a short-lived room lease, selects the next enabled agent, prepares context, calls the configured provider, and persists the turn and event. Keep provider-specific behavior behind the existing adapter boundary.

## 4. Local development

Requirements documented by the project:
- Node.js 22 or newer.
- pnpm 9.15.0.
- PostgreSQL 16 or newer.
- A valid `CONCLAVE_CREDENTIALS_KEY` for encrypted per-user provider credentials.

From a local clone:

```bash
git clone https://github.com/itz-ben-zw/conclave.git
cd conclave/conclave
pnpm install
cp .env.example .env
```

Set the values in `.env` using `.env.example` as the template. On current `main`, the important values are:
- `DATABASE_URL`: PostgreSQL connection string.
- `SESSION_SECRET`: random secret of at least 32 characters.
- `CONCLAVE_CREDENTIALS_KEY`: base64-encoded 32-byte encryption key, shared by API and worker.
- `FRONTEND_URL=http://localhost:3000`.
- `NEXT_PUBLIC_API_URL=http://localhost:3001`.

Do not put real provider keys in shared server environment variables. After registering/signing in, users add their own keys at `/settings/providers` and configure a Conclave monthly estimate cap at `/settings/usage`.

Then:

```bash
pnpm db:generate
pnpm db:push
pnpm dev
```

Local endpoints:
- Web: http://localhost:3000
- API health: http://localhost:3001/health
- API routes: `/api/v1`

Useful checks:

```bash
pnpm test
pnpm build
pnpm --filter @conclave/api test:integration
```

The API integration tests need a reachable PostgreSQL database. The GitHub Actions workflow provisions a disposable PostgreSQL 16 service, applies the Prisma schema, runs a database smoke test, runs API integration tests, then runs unit tests and builds.

**Database warning:** The current workflow uses `prisma db push`. Do not treat this as a production migration strategy or point development commands at a production database. A reviewed, versioned Prisma migration baseline is still required.

### Generate the credential encryption key

Generate 32 cryptographically random bytes and encode them as base64:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Set the result as `CONCLAVE_CREDENTIALS_KEY` in both API and worker environments. Never commit the generated key. Losing it makes stored credentials unrecoverable without a separately designed recovery/rotation process. This is application-layer encryption, not end-to-end encryption: the server decrypts the key when it calls a provider.

## 5. Current mainline status

The current application mainline includes the following engineering work:

- **SSE cursor:** `conclave/apps/api/src/routes/events.cursor.ts` uses a deterministic keyset cursor based on `createdAt` and `id`. The event route rejects invalid room cursors, pages persisted events, and handles response backpressure. Do not reintroduce timestamp-only cursor logic.
- **Autonomous state:** `conclave/apps/api/src/routes/autonomous.ts` uses transactions and conditional updates for start/pause/resume/stop transitions. PostgreSQL concurrency tests cover competing room-run changes.
- **Worker recovery:** successful provider responses are journalled on `AgentRun` before final message persistence, then cleared after commit. This narrows the duplicate-call window, but does not guarantee exactly-once provider execution or billing.
- **Provider credentials:** `ProviderCredential` stores user-owned credentials encrypted with AES-256-GCM. User ID and provider are bound as authenticated associated data. API and worker require the same `CONCLAVE_CREDENTIALS_KEY`.
- **Usage accounting:** each paid provider attempt is preflighted against a configured monthly budget and recorded in an append-only ledger. Unknown attempts stay reserved until owner reconciliation. Costs are integer micro-USD based on a versioned exact-model price snapshot.
- **Web settings:** `/settings/providers` manages saved provider-key metadata and credential updates; `/settings/usage` configures monthly budgets and shows current-month usage; `/memory` manages user memories and memory privacy settings.
- **Memory privacy:** the worker excludes private memories, respects user memory opt-out, enforces per-agent read grants/denials, ranks eligible memories lexically, and caps injected context. Automatic capture remains disabled; agent write grants are unsupported.

The technical audit at `conclave/docs/development/PHASE-1-TECHNICAL-BASELINE.md` records an earlier audited commit (`3ece1ac7...`). Treat it as a historical findings register, not an unquestioned description of current source. Re-check each finding against the branch being changed.

## 6. Merged roadmap work and remaining branches

The following roadmap pull requests are merged into `main`:

| PR | Shipped work | Merge commit |
|---|---|---|
| [#14](https://github.com/itz-ben-zw/conclave/pull/14) | Accurate recovery/SSE documentation | `522ddba6a660d5f8712227bdd81f52d44305b366` |
| [#16](https://github.com/itz-ben-zw/conclave/pull/16) | Per-user provider credential encryption and authenticated credential routes | `7c91259dbca6f42578457347fc1cacee18a83c86` |
| [#18](https://github.com/itz-ben-zw/conclave/pull/18) | Monthly budget enforcement, provider-attempt ledger, reconciliation, and versioned pricing | `f54282818284668b10d0c21ff86bf0fe85ba4332` |
| [#20](https://github.com/itz-ben-zw/conclave/pull/20) | Provider-key and usage-budget settings screens | `16ae4b13fc5eef8817350e6b0f5821da68f99955` |
| [#21](https://github.com/itz-ben-zw/conclave/pull/21) | Structured memory, privacy controls, per-agent read permissions, ranked retrieval, and Memory settings UI | `d435f3aa5a85ab3a029f5d75cf0b0857fc8effd9` |

All five PRs were merged on 2026-12-07. The repository is public and `main` is the default branch. Refresh the live head and CI before changing code.

### Historical Phase 3 branch

The old `phase-3/memory-intelligence` branch was the source of the memory feature, but it was **not** merged directly. Its portable changes were ported to a new branch based on current `main`, reviewed, tested, and merged as PR #21. The feature branch used for that work was `phase-3/memory-intelligence-mainline`.

Do not revive or merge the old `phase-3/memory-intelligence` branch wholesale. It predates the credential-encryption and usage-budget merges and has divergent Prisma/worker code. Current memory functionality is already in `main`.

Other branches such as `fix/sse-lossless-cursor`, `fix/atomic-room-run-transitions`, `fix/durable-provider-response-recovery`, and `master` are historical/diverged lines. Compare before reusing; do not make one of them the new base.

Useful commands after cloning:

```bash
git fetch origin --prune
git status --short
git log -8 --oneline origin/main
git branch -r
```

## 6A. Current UI redesign in progress

- Draft PR: [#22 - Apple-inspired chat workspace](https://github.com/itz-ben-zw/conclave/pull/22).
- Branch: `design/apple-inspired-chat-workspace`, based on the latest `main` after PR #21.
- Direction: original Conclave interface informed by Apple's restrained visual language and familiar chat patterns from ChatGPT, Claude and Gemini. Use warm near-white surfaces, subtle dividers, careful typography, generous whitespace, compact controls and responsive navigation. Do not copy another product pixel-for-pixel.
- Implemented in this branch: shared responsive workspace shell; desktop sidebar/mobile navigation; chat-first home page; conversation-first room layout; participant and room-memory controls tucked into a disclosure panel; shared shell applied to agents, memory and provider/usage settings; design contract updated.
- The conversation remains the primary surface. Keep advanced controls out of the way unless the user opens them.
- CI run on the initial PR head: [47831138624](https://github.com/itz-ben-zw/conclave/actions/runs/47831138624). Refresh the PR checks after any subsequent commit.
- Manual browser inspection at 360-390px, 768px, 1280px and 1440px is still required. Do not claim visual QA from CI alone.
- PR #22 is intentionally draft and has not been merged. Do not merge without reviewing the UI at the required breakpoints and confirming all tests/builds pass.

## 7. Current product surface

### Provider credentials

- `GET /api/v1/credentials` returns provider names and timestamps only.
- `PUT /api/v1/credentials/:provider` saves or replaces the signed-in user's key.
- `DELETE /api/v1/credentials/:provider` removes the signed-in user's key.
- The web interface is `/settings/providers`.
- Secrets are never returned to the browser after saving. The API and worker decrypt owner-scoped records server-side when needed.

### Memory privacy and retrieval

- `GET/PATCH /api/v1/users/me/memory-settings` reads/updates user memory injection, prompt limits, and default retention.
- `GET /api/v1/users/me/memory-permissions`, `PUT /api/v1/users/me/memory-permissions/:agentId`, and `DELETE /api/v1/users/me/memory-permissions/:agentId` manage per-user, per-agent read overrides.
- The web interface is `/memory`; new user memories default to private.
- The worker retrieves eligible memories through lexical term-overlap ranking, with importance, confidence, and recency used in ranking and bounded prompt context.
- Private memories are not injected. User-level memory opt-out disables memory injection. Explicit per-agent allow/deny rules are applied.
- Automatic memory extraction remains disabled and is not implemented. Agent write grants are not supported; validation constrains `canWrite` to false. Retrieval is not semantic/vector search.

### Usage and budget

- `GET /api/v1/usage/pricing` returns the versioned exact-model catalogue and source URLs.
- `GET /api/v1/usage/budget` and `PUT /api/v1/usage/budget` read/configure the user's current UTC-month cap.
- `GET /api/v1/usage/summary` and `GET /api/v1/usage/ledger` return owner-scoped activity.
- `POST /api/v1/usage/attempts/:attemptKey/reconcile` appends an owner-submitted adjustment for an unknown attempt.
- The web interface is `/settings/usage`.

The catalogue is versioned `2026-12-07`. New-agent defaults in the web UI are currently `gpt-5.4-mini`, `gemini-2.5-flash`, and `claude-sonnet-5-5`. Older exact IDs are retained in the catalogue where needed for existing configurations; verify model lifecycle and pricing before introducing new defaults.

**Accounting boundary:** budgets are enforced against Conclave's preflight cost estimates, not provider-side hard spending caps or guaranteed invoice totals. Tokenization, hidden overhead, price changes, taxes, and unsupported billing dimensions can create invoice differences. Unknown reservations must not be silently refunded to make the balance look better.

## 8. Remaining work and known limitations

Verify each item against the chosen branch before implementing, because some may have changed since the original baseline audit.

### Product and account lifecycle
- Google OAuth is not implemented.
- Email verification and password recovery are not implemented.
- Automatic memory extraction is disabled and not implemented.
- Current main memory retrieval is lexical relevance ranking, not semantic/vector search. Agent write grants are unsupported. Memory CRUD remains manual; memory settings and read permissions have a user-facing `/memory` interface.

### Security, reliability, and operations
- API rate limiting and authentication throttling remain process-local. A multi-instance deployment needs a shared limiter such as Redis/Valkey.
- A reviewed Prisma migration baseline is outstanding; `db push` is used in the current workflow.
- Production monitoring, alerting, backup/restore rehearsal, deployment hardening, and incident runbooks remain to be established.
- No production deployment or production recovery behavior was verified during this inspection.
- The settings UI has passed CI builds, but a full manual browser/accessibility review at mobile, tablet, and desktop sizes is still required. Load and multi-worker stress tests must not be claimed unless actually performed.
- Provider idempotency guarantees differ. Do not promise exactly-once calls or billing.

### UI and engineering quality
- Follow `conclave/DESIGN.md`: conversation first, visible orchestration states, clear human/agent attribution, restrained visual styling, responsive layouts, keyboard support, visible focus, contrast, and reduced-motion support.
- Test mobile, tablet, and desktop widths when browser tooling is available.
- Preserve the existing API and UI contracts unless the task explicitly requires a change.
- Avoid broad rewrites, opportunistic dependency upgrades, and unrelated cleanup.

## 9. How the next model should work

1. Inspect `git status`, current branch, and HEAD before editing. Do not overwrite uncommitted user work.
2. Read `conclave/AGENTS.md`, `conclave/README.md`, and `conclave/DESIGN.md`.
3. Refresh GitHub PRs and workflow runs. Treat this file's branch/CI notes as a dated snapshot.
4. The next substantial roadmap item is production hardening: establish a reviewed Prisma migration baseline, replace process-local rate limiting for multi-instance deployments, add observability and alerting, and rehearse backup/restore. Do not start by rewriting the architecture or reviving already-merged feature branches.
5. Trace a change end-to-end across UI, API validation, ownership checks, database, worker/provider behavior, and SSE events where relevant.
6. Make small changes and add regression tests. Prefer PostgreSQL integration tests for concurrency and ownership guarantees.
7. Run the checks that apply, inspect their actual output, and state exactly what passed or was blocked. Never claim to have run browser checks, migrations, tests, or deployment if you did not.
8. At handoff, update this document when branch relationships, implemented features, or critical limitations materially change.

The owner is using AI coding assistants as part of the development process. Explain significant technical decisions in accessible language, give exact commands, and distinguish verified facts from assumptions. Do not assume access to local files, a database, deployment accounts, provider API keys, or secrets unless those are explicitly available in the current session.

## 10. Public-repository safety checklist

Before or immediately after changing repository visibility to public:
- Review all branches, open pull requests, and commit history, not only the current `main` tree.
- Run a proper secret scanner across all refs/history and inspect its findings.
- The current default-branch tree contained `conclave/.env.example` as its only environment-named file, and the `.gitignore` excludes `.env` and `.env.*` while allowing `.env.example`. A quick code search found test-only placeholder `sk-test` strings, not a real key. **This is not a complete historical secret audit.**
- If any real credential was ever committed, remove it from the repository history where appropriate and rotate/revoke it with the provider. Deleting a secret from the latest file is not enough.
- Remember that making the repository public exposes its source, branches, tags, issues, pull requests, and commit history to everyone.
- Do not put local machine paths, personal information, production data, database URLs, generated keys, or private provider responses into this file or other public documentation.

## 11. Temporary Render preview deployment

- A Render Blueprint named **Conclave mobile preview** has been created in the connected Render workspace. Blueprint ID: `exs-dcbbejlg1s2s73baiddg`. It is not yet applied; no Conclave services or database have been created.
- Blueprint file: repository-root `render.yaml`. It defines two free Frankfurt web services and one free Frankfurt PostgreSQL 17 database. The API service starts the Fastify API and orchestration worker together through `conclave/scripts/start-preview.mjs` to avoid a paid background-worker instance for this temporary test environment.
- The preview DB is Render Free Postgres: 1 GB, no backups, and it expires after 30 days. It is for temporary testing only, not real user data or production. Render free web services sleep after inactivity and share the workspace's 750 free instance-hours/month.
- The API uses a production `SameSite=None; Secure` session cookie so credentialed browser requests from the separate web/API origins can work. `FRONTEND_URL` and `NEXT_PUBLIC_API_URL` are wired using Render service environment references to `RENDER_EXTERNAL_URL`, so Render's generated suffixes do not break the URLs.
- Start script applies the current Prisma schema using `pnpm db:push` before starting API and worker. This is intentionally preview-only. A reviewed migration baseline is still required before production.
- Render Blueprint plan was generated successfully and contains only free-plan resources. Dashboard review/apply is still required; do not claim deployment exists until the plan is approved and all services are Live.
- The current CI run for commit `2f395402cb6c6bf73b1cdc35619d0eadd9c191ef` was still running at the time of this note. Check the latest GitHub Actions result before applying the plan.
- Plan review URL: https://dashboard.render.com/blueprint/exs-dcbbejlg1s2s73baiddg/sync/exe-dcbbet3m8hqs73f10l2g

---

**Handover rule:** Continue from the real repository state. Do not rebuild Conclave from scratch, do not assume old audit findings are still current, and do not confuse work on an unmerged feature branch with functionality already shipped on `main`.
