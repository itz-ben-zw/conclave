---
name: frontend-design
description: Design, implement or improve Conclave web interfaces using the existing Next.js, React and Tailwind stack. Use for new screens, component work, responsive layouts and visual polish.
---

# Frontend Design Skill

## Required context

Before changing UI, read:
- `AGENTS.md`
- `DESIGN.md`
- The relevant route, components, styles and tests
- The package scripts and installed UI/icon libraries

## Workflow

1. **Understand the task.** Identify the user, job-to-be-done, entry point, success state and important edge cases. Ask for clarification only when a missing requirement blocks implementation.
2. **Audit before building.** Reuse the current design system, component primitives and established patterns. For an existing screen, document what should be preserved before proposing changes.
3. **Choose a clear direction.** State the intended hierarchy, density, responsive behavior and interaction model in a short implementation note. Do not default to a generic centered hero, gradient wash or grid of identical cards.
4. **Implement the whole state model.** Include loading, empty, error, success, disabled, permission-denied and long-content states as relevant.
5. **Preserve contracts.** Do not silently rename routes, navigation items, form fields, API payloads or database concepts during a visual task.
6. **Validate.** Run relevant checks and inspect the screen in a browser at mobile, tablet and desktop sizes. Use Playwright CLI or the project's existing browser tests when available.
7. **Report.** Summarize the design decisions, files changed, checks run and anything not verified.

## Conclave-specific guidance

- The conversation timeline is the primary workspace.
- Human and AI-agent authorship must be immediately legible.
- Agent activity states must be accurate and text/icon supported, not color-only.
- Memory scope must be explicit.
- Keep advanced provider and orchestration controls discoverable without crowding the conversation.
- Prefer calm, purposeful motion over decorative animation.
- Use existing Tailwind tokens and components; do not invent a parallel design system.

## Quality bar

A screen is not finished because it compiles. It must communicate hierarchy, handle real content, work with keyboard and touch, survive narrow viewports, and make failures understandable.
