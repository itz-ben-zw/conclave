# Conclave: AI Agent Handover

> **Purpose:** Read this file when another AI model, coding agent, or developer takes over Conclave after a context limit or a change of assistant. It is a continuity brief, not a substitute for inspecting the current repository.

**Last inspected:** 2026-12-07  
**Repository:** https://github.com/itz-ben-zw/conclave  
**Default branch:** `main`  
**Application source baseline inspected:** `7f558a55dfa2cb496e138d65edd389eb9aad73a1`  
**Project status:** Active development; not production-ready. This file and its root README link were added as documentation-only commits after the source inspection.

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
- Agent-private, user, and room-shared memory records.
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
- At least one provider key for autonomous generation on the current `main` branch.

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
- `FRONTEND_URL=http://localhost:3000`.
- `NEXT_PUBLIC_API_URL=http://localhost:3001`.
- At least one of `OPENAI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, or `ANTHROPIC_API_KEY`.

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

### Important difference on the Phase 2 branch

The Phase 2 credential work replaces shared provider environment keys with per-user encrypted credentials. That branch requires a valid `CONCLAVE_CREDENTIALS_KEY` (base64-encoded 32-byte key) in both API and worker environments, and provider keys are configured through authenticated user-scoped credential routes. Do not mix the `main` setup instructions with the Phase 2 branch setup. Read that branch's updated `conclave/README.md` and `conclave/.env.example` before running it.

The Phase 2 docs provide this key-generation command:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Never commit the generated key. Losing it makes stored credentials unrecoverable unless a separately designed key-recovery/rotation process exists.

## 5. Current mainline status

The application source was inspected on the `main` branch at this baseline commit before the handover documentation commits:

```
7f558a55dfa2cb496e138d65edd389eb9aad73a1
fix(worker): journal provider responses for crash recovery
2026-11-03
```

The handover file and top-level README link were then committed to `main`; those commits only add/update documentation. Refresh the live HEAD before making code changes.

Notable implementation details already present in the inspected application source:

- **SSE cursor:** `conclave/apps/api/src/routes/events.cursor.ts` builds a deterministic keyset cursor using `createdAt` plus `id` as a tie-breaker. `events.ts` rejects an invalid room cursor, pages through persisted events, and pauses polling while the response is backpressured. Do not reintroduce timestamp-only cursor logic.
- **Autonomous state:** `conclave/apps/api/src/routes/autonomous.ts` uses transactions and conditional updates for start/pause/resume/stop transitions. There are PostgreSQL concurrency tests in `room-concurrency.integration.test.ts`.
- **Worker recovery:** the latest mainline worker/database changes journal successful provider responses on `AgentRun` before final message persistence, then clear the journal after commit. This narrows the duplicate-call window. It is **not exactly-once provider execution or billing**: a crash/database failure before the response journal is durably stored can still lead to another provider call.
- **No-agent policy:** the current worker marks a run failed and emits an event when no enabled agents are available; do not rely on older audit statements that describe an indefinitely running empty room.

The technical audit at `conclave/docs/development/PHASE-1-TECHNICAL-BASELINE.md` is useful, but it records an earlier audited commit (`3ece1ac7...`) rather than the current main HEAD. Treat it as a historical findings register, not an unquestioned description of the current source. Re-check every finding against the branch being changed. In particular, the current mainline has since gained SSE cursor handling, transactional run transitions, and provider-response journaling.

## 6. Important branch and pull-request map

**Do not start by merging branches.** Several substantial lines of work exist outside `main`. Their relationships were checked on 2026-12-07.

| Branch / PR | What it contains | State at inspection |
|---|---|---|
| `main` | Current application baseline | Default branch |
| PR [#14](https://github.com/itz-ben-zw/conclave/pull/14), `docs/accurate-worker-recovery-status` | Updates README to describe current SSE and provider-response recovery accurately | Open draft; targets `main`; documentation-only |
| PR [#16](https://github.com/itz-ben-zw/conclave/pull/16), `phase-2/credential-encryption-foundation` | Owner-scoped provider credentials encrypted with AES-256-GCM; key validation; credential routes; worker/API integration and PostgreSQL tests | Open draft; targets `main` |
| PR [#18](https://github.com/itz-ben-zw/conclave/pull/18), `phase-2/usage-and-budget-controls` | Monthly usage budgets, per-attempt reservation/settlement, append-only ledger, manual reconciliation, versioned model pricing, tests and docs | Open draft; stacked on `phase-2/credential-encryption-foundation`, not directly on `main` |
| `phase-3/memory-intelligence` | Adds memory ranking/retrieval and related API/schema/tests on top of much of the Phase 2 work | Separate, diverged line; no matching open PR was found |
| `fix/sse-lossless-cursor`, `fix/atomic-room-run-transitions`, `fix/durable-provider-response-recovery` | Earlier focused fix branches | Diverged from main; compare before reusing |
| `master` | Separate old history | No common ancestor with current `main`; do not use as the working base |

### Phase 2 status and recommended integration direction

The branch `phase-2/usage-and-budget-controls` was 84 commits ahead of `main` and had no commits behind it at inspection. Its exact HEAD was `92a02ef60721a54084daf6bcac49dc953eab4971`. GitHub Actions reported successful CI on that exact HEAD on **2026-12-03** (including the workflow run linked from PR #18).

That branch includes the credential-encryption work plus monthly usage/budget controls. It is the most recently updated and CI-verified integration candidate found during this inspection. This is not a recommendation to merge without review.

The sequence represented by the open PRs is:
1. PR #16: encrypted provider credential foundation.
2. PR #18: usage accounting and budget enforcement, currently stacked on the Phase 2A branch.
3. After Phase 2A is accepted, retarget/rebase Phase 2B onto the intended base and rerun CI.

### Phase 3 memory branch relationship

`phase-3/memory-intelligence` was 90 commits ahead of `main`, with no commits behind it at inspection. However, it is **not** a simple extension of the current Phase 2 usage branch: comparing the two showed them diverged (11 commits unique to the memory branch and 5 unique to the usage branch at inspection).

The memory branch contains a lexical memory ranking/retrieval module using query-term overlap, importance, confidence, and recency. It is not semantic/vector retrieval. Its README still lists automatic memory extraction and semantic/vector search as unimplemented. To combine this work with Phase 2, compare the shared API, worker, Prisma schema, and shared types carefully; do not merge the two branches blindly or discard the newer December pricing/accounting changes.

Useful commands after cloning:

```bash
git fetch origin --prune
git log --oneline --left-right origin/phase-2/usage-and-budget-controls...origin/phase-3/memory-intelligence
git diff --stat origin/main...origin/phase-2/usage-and-budget-controls
git diff --stat origin/phase-2/usage-and-budget-controls...origin/phase-3/memory-intelligence
```

Check the live PR state and CI again before acting. Branch and PR state can change after this handover was written.

## 7. Capabilities that are not on current main

The following features are present in the Phase 2 branch/PR work, not in the current mainline baseline:
- Per-user provider credentials encrypted at rest with AES-256-GCM and owner/provider context authenticated as associated data.
- A required master encryption key validated at API and worker startup.
- User-scoped credential create/list/delete operations; responses are designed not to return plaintext or ciphertext.
- Per-user monthly usage budgets and a ledger for provider attempts.
- Preflight estimated-cost reservations, settlement using reported token usage, conservative unknown-attempt accounting, and owner-scoped manual reconciliation.
- A versioned price catalogue using integer micro-USD calculations.

Important accounting boundary: these budgets enforce Conclave's estimates, not provider-side hard spending limits or guaranteed invoice totals. Tokenization, provider pricing changes, overhead, taxes, and unsupported billing dimensions can cause the final provider bill to differ. Unknown/ambiguous attempts must not be silently refunded just to reduce a displayed balance.

## 8. Remaining work and known limitations

Verify each item against the chosen branch before implementing, because some may have changed since the original baseline audit.

### Product and account lifecycle
- Google OAuth is not implemented.
- Email verification and password recovery are not implemented.
- Automatic memory extraction is not implemented.
- Current main memory retrieval is based on recent records rather than semantic/vector search. The Phase 3 branch adds lexical ranking, not embeddings/vector search.
- Memory permissions/settings require further enforcement and verification; inspect the Phase 3 branch before assuming its state.

### Security, reliability, and operations
- Current main provider keys are shared server environment variables. The Phase 2 branch changes this to owner-scoped encrypted credentials.
- Current main rate limiting and authentication throttling are process-local. A multi-instance deployment needs a shared limiter such as Redis/Valkey.
- A reviewed Prisma migration baseline is outstanding; `db push` is used in the current workflow.
- Production monitoring, alerting, backup/restore rehearsal, deployment hardening, and incident runbooks remain to be established.
- No production deployment or production recovery behavior was verified during this inspection.
- Browser, accessibility, load, and multi-worker stress verification must not be claimed unless actually performed.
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
4. Decide with the owner whether the next task is to finish Phase 2, integrate Phase 3 memory work, or address a narrower issue. Do not silently merge or force-push.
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

---

**Handover rule:** Continue from the real repository state. Do not rebuild Conclave from scratch, do not assume old audit findings are still current, and do not confuse work on an unmerged feature branch with functionality already shipped on `main`.
