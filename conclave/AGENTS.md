# Conclave Agent Instructions

These instructions apply to the application workspace. The repository root contains a wrapper README; the actual application and pnpm workspace live in this `conclave/` directory.

## Project facts

- Product: Conclave, a multi-agent AI collaboration platform.
- Stack: Next.js 15, React 19, Tailwind CSS 4, Fastify 5, TypeScript, Node.js workers, PostgreSQL, Prisma 5, pnpm.
- Runtime shape: web app, API and autonomous worker share the PostgreSQL database. Room events are persisted and streamed through SSE.
- Providers currently include OpenAI, Google Gemini and Anthropic.
- Read this file together with [README.md](README.md), [DESIGN.md](DESIGN.md), and relevant architecture decisions before making changes.

## Non-negotiable workflow

1. Inspect the relevant code, tests, package scripts and current Git diff before editing.
2. Trace a feature through its full path: UI, API contract, validation, authorization, persistence, worker/provider behavior and realtime events where applicable.
3. Preserve existing architecture and public contracts unless the task explicitly requires changing them. Explain and test any necessary contract change.
4. Prefer small, cohesive changes. Do not perform opportunistic rewrites, broad formatting, dependency upgrades or unrelated cleanup.
5. Never claim a test, build, browser check or deployment succeeded unless you ran it and inspected the result.
6. Before finishing, report changed files, commands actually run, results, known gaps and any manual steps.

## Engineering rules

- Use TypeScript strictness already configured by the project. Avoid `any`; use `unknown` and narrow it when input is untrusted.
- Validate all external input at API boundaries. Treat provider output, browser input, database content and webhook/event payloads as untrusted.
- Enforce ownership and tenant isolation on the server for every user-owned resource. Hiding a button is not authorization.
- Keep secrets server-side. Never expose provider keys, session secrets, database URLs or private environment values to browser code, logs, screenshots or committed files.
- Use Prisma through the existing database package and follow existing transaction conventions. Do not introduce raw SQL unless the current abstraction cannot safely express the operation.
- Keep provider-specific behavior behind the existing provider adapter boundary.
- Make asynchronous worker operations retry-safe where possible. Consider leases, duplicate execution, idempotency, cancellation and partial failure before changing orchestration.
- Persist durable room state before publishing corresponding realtime notifications. Do not make SSE the source of truth.
- Add or update unit, integration and end-to-end tests at the layer where the behavior can be meaningfully verified.
- Keep accessibility in scope: semantic elements, keyboard operation, visible focus, labels, reduced-motion support and adequate contrast.
- Do not add a dependency for a small utility without checking whether the workspace already has an equivalent.

## Design and frontend rules

- Follow [DESIGN.md](DESIGN.md). It is the product-specific source of truth.
- Use existing components, tokens and patterns before introducing new ones.
- Do not silently change navigation labels, route structure, form field names, API contracts or user workflows during a visual redesign.
- Avoid generic AI-dashboard patterns, decorative gradients, excessive glassmorphism, arbitrary animation and emoji as a substitute for product iconography.
- Design for loading, empty, error, success, disabled and long-content states, not only the ideal screenshot.
- Test responsive layouts at narrow mobile, tablet and desktop widths.
- Respect reduced-motion preferences and do not make animation necessary to understand state.

## Security and privacy

- Never put real user data, credentials, provider responses containing private data, or production tokens into fixtures, screenshots, test reports or committed examples.
- Use synthetic test identities and local/test provider credentials.
- Do not weaken authentication, rate limits, tenant checks, CSP, validation or secret handling to make a test pass.
- For security-sensitive changes, add a regression test and describe the threat being addressed.

## Definition of done

A change is complete only when:
- The implementation matches the requested behavior and existing architecture.
- Relevant tests pass, or blocked tests are explicitly identified with the reason.
- Type checking/lint/build checks appropriate to the change have been run.
- UI changes have been inspected in a real browser at relevant viewports when browser tooling is available.
- Documentation and examples match the implementation.
- The final report distinguishes verified results from assumptions or follow-up work.

## Scope boundaries

- Do not edit files outside this application workspace unless the task requires it.
- Do not commit `.env`, credentials, generated secrets, local database files, browser profiles, traces containing private data or build output.
- Do not deploy, merge a pull request, modify production data or rotate credentials unless explicitly instructed.
