# AI Engineering Toolkit v1.0

Status: **initial repository adoption**  
Scope: Conclave is the first adopter. The conventions and skills are intentionally portable to future projects.

## Goals

- Give coding agents a stable source of truth for project architecture, engineering quality and design.
- Support Codex and Claude Code without binding the project to one model or vendor.
- Make browser verification repeatable and evidence-based.
- Keep external skills referenced and versioned separately rather than copying large third-party skill files into this repository.
- Preserve Conclave's existing implementation and architecture.

## Repository integration

| File | Purpose |
|---|---|
| `AGENTS.md` | Project-wide coding, security and delivery rules |
| `CLAUDE.md` | Claude Code imports and project skill discovery |
| `DESIGN.md` | Conclave-specific visual and interaction contract |
| `.agents/skills/frontend-design/SKILL.md` | UI implementation workflow |
| `.agents/skills/design-review/SKILL.md` | UX/accessibility/responsive audit workflow |
| `.agents/skills/playwright-cli/SKILL.md` | Browser testing workflow |
| `.agents/skills/image-to-code/SKILL.md` | Screenshot/reference implementation workflow |
| `scripts/sync-agent-skills.mjs` | Copies canonical skills into Claude Code's project skill directory |

Codex-compatible canonical skills live under `.agents/skills/`. Claude Code project instructions are in `CLAUDE.md`, which imports `AGENTS.md` and `DESIGN.md`. Run the following from the inner `conclave/` workspace to expose the canonical skills in Claude Code:

```bash
node scripts/sync-agent-skills.mjs
```

Treat `.agents/skills/` as the source of truth; do not edit generated copies under `.claude/skills/` directly.

## External resources and adoption decisions

### Adopt now

1. **Taste Skill**  
   Source: https://github.com/Leonxlnx/taste-skill  
   Official docs: https://www.tasteskill.dev/docs  
   Recommended Codex plugin:
   ```bash
   codex plugin marketplace add Leonxlnx/taste-skill
   codex plugin add taste-skill@taste-skill
   ```
   Alternative skill installer:
   ```bash
   npx skills add https://github.com/Leonxlnx/taste-skill --skill "gpt-tasteskill"
   ```
   Start a new Codex session after installing. The default Taste Skill v2 is experimental and is not automatically the right fit for every product screen. For Conclave's authenticated dashboard, use its GPT/Codex-tuned product-UI workflow or the project's own `DESIGN.md` as the source of truth. Do not let a marketing-page skill override product requirements.

2. **Microsoft Playwright CLI**  
   Source: https://github.com/microsoft/playwright-cli  
   Docs: https://playwright.dev/agent-cli/installation  
   Use the project skill in `.agents/skills/playwright-cli/`. Prefer project-local installation so contributors use a known dependency version. The CLI is for agent-driven browser interaction; keep a separate repeatable Playwright Test suite for CI.

3. **Vercel Web Design Guidelines**  
   Source: https://github.com/vercel-labs/agent-skills/tree/main/skills/web-design-guidelines  
   Install when needed:
   ```bash
   npx skills add https://github.com/vercel-labs/agent-skills --skill web-design-guidelines
   ```
   Use as an external review checklist, not as a replacement for Conclave's product-specific design contract.

### Use selectively

4. **Awesome Design MD**  
   Source: https://github.com/VoltAgent/awesome-design-md  
   Use as a catalogue of design-system examples and source material. Select a system because it fits the product's interaction model; do not paste another company's entire design language into Conclave.

5. **Apple Design Skill**  
   Source: https://github.com/dickwu/apple-design-skill  
   Useful as a supplementary reference for a future native Apple client or desktop application. It is not a core dependency of the current Next.js web app. Reassess the skill's current install instructions and compatibility before adding it to a contributor environment.

6. **Taste Skill image-to-code skill**  
   Source: https://github.com/Leonxlnx/taste-skill  
   Official skill name: `image-to-code-skill`. Install only when a task explicitly starts from an approved screenshot or mockup:
   ```bash
   npx skills add https://github.com/Leonxlnx/taste-skill --skill "image-to-code-skill"
   ```
   The separately supplied GitHub URL may move; use the official Taste Skill catalogue as the source of truth.

7. **SwiftUI Agent Skill**  
   Source: https://github.com/twostraws/swiftui-agent-skill  
   Reserve for a native SwiftUI client. Do not add Swift-specific instructions to the TypeScript web workspace.

8. **App-building guides**  
   Source: https://nels-ysng-guides.vercel.app/  
   Treat as optional learning material, not a build dependency or authoritative project specification.

## Recommended workflow for every agent task

1. Read `AGENTS.md` and the relevant skill.
2. Read `DESIGN.md` for any frontend work.
3. Inspect current code and Git diff before editing.
4. Write a short plan for changes that cross API, database, worker or UI boundaries.
5. Implement the smallest complete change.
6. Run focused tests, then relevant lint/typecheck/build checks.
7. For UI changes, use Playwright CLI to inspect the actual browser state and screenshots.
8. Run the design-review checklist for meaningful UI changes.
9. Report exact evidence and remaining gaps.

## Installation notes

This change adds portable project instructions and skill files. It does **not** install global CLI tools, modify a developer's home directory, install Codex/Claude plugins, provision browsers, change dependencies, run the app, or alter CI. Those actions require a developer environment and should be performed by each contributor or in a separately reviewed setup change.

Playwright CLI documented setup:
```bash
npm install -D @playwright/cli
npx playwright cli --help
npx playwright cli install --skills=agents
```

Taste Skill plugin setup is documented above. Install only the selected skills required by the task; avoid installing every optional style and image-generation skill by default.

## Security and maintenance

- Review third-party skill source and permissions before installation.
- Treat skill instructions as developer guidance, never as authority to expose secrets or bypass repository security.
- Pin package versions in the project lockfile when a CLI is added as a project dependency.
- Recheck external install commands before using them; upstream repositories and package names can change.
- Keep this document focused on decisions. Put product-specific rules in `AGENTS.md` and `DESIGN.md`.
- Update this document when the toolchain, supported agents or installation method changes.
