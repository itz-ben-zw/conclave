---
name: design-review
description: Audit Conclave UI for usability, accessibility, responsive behavior and consistency with the product design system. Use before shipping frontend changes or reviewing a redesign.
---

# Design Review Skill

## Inputs

Inspect the implementation, running application when available, relevant tests and:
- `AGENTS.md`
- `DESIGN.md`
- `docs/development/AI-ENGINEERING-TOOLKIT.md`

## Review procedure

1. Identify the changed routes/components and the user task they support.
2. Inspect the rendered UI at 360–390px, 768px, 1280px and 1440px where practical.
3. Review hierarchy, typography, spacing, content density, alignment, consistency and responsive transitions.
4. Check interaction states: hover, focus, active, disabled, loading, empty, error and success.
5. Check keyboard navigation, visible focus, semantic structure, labels, contrast, reduced motion and screen-reader announcements.
6. Verify that room state and agent activity indicators reflect real application state.
7. Check realistic long messages, code blocks, multiple agents, missing avatars, long names and error messages.
8. Compare screenshots before and after when available. Do not approve based on a single ideal-state screenshot.

## Severity

- **Blocker:** inaccessible or broken primary workflow, data loss, misleading agent state, security/privacy leak.
- **Major:** important responsive failure, unreadable content, inaccessible interaction, broken navigation or inconsistent state.
- **Minor:** visual inconsistency or polish issue that does not block the task.
- **Suggestion:** optional improvement with a clear user benefit.

## Output format

For each finding provide:
- Severity
- Route/component and reproducible location
- What is wrong and why it matters
- Concrete recommendation

End with:
- Blockers / majors / minors / suggestions counts
- What was actually tested
- What could not be verified

Do not invent issues from source code alone when the rendered behavior could not be inspected. Mark those as unverified.
