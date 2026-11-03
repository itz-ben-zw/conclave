---
name: image-to-code
description: Recreate a user-provided or approved reference interface in Conclave while preserving product behavior, accessibility and responsive quality. Use when the task explicitly includes a screenshot or visual reference.
---

# Image-to-Code Skill

## Rules

- Use only screenshots, mockups or image references supplied by the user or explicitly approved for this task.
- Treat the reference as visual guidance, not proof of correct behavior, content, routes or data.
- Do not identify or copy proprietary assets, logos or brand marks unless the user has rights or explicitly requests use of their own supplied assets.
- Preserve Conclave's navigation, routes, API contracts, form names and interaction behavior unless the task explicitly requests a functional change.
- Read `DESIGN.md` and inspect existing components before writing code.

## Workflow

1. **Analyze the reference:** identify layout regions, hierarchy, spacing rhythm, typography, color roles, component states and responsive clues.
2. **Separate visual facts from assumptions:** list what is visible and what must be inferred. Do not invent hidden interactions as if they were in the reference.
3. **Map to existing components:** reuse the project's tokens and primitives. Note where a new component is genuinely needed.
4. **Implement responsively:** reproduce the important visual hierarchy without hard-coding screenshot dimensions or causing horizontal overflow.
5. **Preserve accessibility:** provide semantic markup, labels, keyboard operation, visible focus and adequate contrast.
6. **Compare:** inspect the implementation beside the reference at the same viewport. Fix the largest hierarchy, spacing and typography differences first.
7. **Verify behavior:** ensure the page still works with realistic content and all relevant interaction states.

## Deliverable

Report the visual decisions, assumptions, components reused/created, responsive checks, functional checks and any reference details that could not be reproduced faithfully.
