---
name: playwright-cli
description: Use Microsoft's Playwright CLI to inspect Conclave in a real browser, exercise user journeys, capture screenshots and diagnose UI behavior. Use for browser verification, not as a substitute for unit or integration tests.
---

# Playwright CLI Skill

## Setup

Official documentation: https://playwright.dev/agent-cli/installation

Recommended project-local setup:

```bash
npm install -D @playwright/cli
npx playwright cli --help
npx playwright cli install --skills=agents
```

Alternatively, global setup:

```bash
npm install -g @playwright/cli@latest
playwright-cli --help
playwright-cli install --skills=agents
```

Use the CLI syntax documented by the installed version. The official docs may evolve; check `--help` rather than assuming a command exists.

## Safe test procedure

1. Confirm the local web/API services are running and use a local or dedicated test database.
2. Use synthetic accounts, synthetic messages and test provider credentials only.
3. Never enter real passwords, production API keys, personal data or private provider responses into a browser session or screenshot.
4. Open the application and inspect the page snapshot before interacting.
5. Use accessible labels and current element references from the latest snapshot. Do not reuse stale element references after navigation or major page changes.
6. Exercise the requested user journey, including negative and recovery paths.
7. Capture screenshots at relevant viewports and inspect the actual images.
8. Close browser sessions when finished. Do not commit browser profiles, storage state, traces or screenshots containing sensitive information.

## Useful commands

```bash
playwright-cli open http://localhost:3000
playwright-cli snapshot
playwright-cli screenshot
playwright-cli list
playwright-cli close
```

If using a local package, invoke the equivalent documented commands through `npx playwright cli`.

## Conclave journeys to prioritize

- Register and sign in with a synthetic account.
- Create a room and add/remove agents.
- Send a human message and verify persisted display.
- Start, pause, resume and stop autonomous discussion.
- Verify round-robin turn order and truthful agent status indicators.
- Verify that room events appear without refreshing and remain persisted after reload.
- Exercise memory visibility and scope boundaries.
- Verify that a user cannot access another user's room, agent or memory.
- Test provider failure, retry and recovery states using controlled test conditions.

## Important distinction

Playwright CLI is an agent-oriented browser-control interface. It does not replace:
- Unit tests for isolated logic.
- API integration tests for persistence and tenant isolation.
- Playwright Test (or the existing test runner) for repeatable automated end-to-end suites.

Do not report a journey as passed unless the final state was observed and asserted.
