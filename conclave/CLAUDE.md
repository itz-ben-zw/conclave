# Claude Code Project Instructions

@AGENTS.md
@DESIGN.md

The canonical project skills are stored in `.agents/skills/`. Before starting a task that matches a specialist skill, read its `SKILL.md`. To expose them in Claude Code's native project skill directory, run:

```bash
node scripts/sync-agent-skills.mjs
```

This copies the canonical skills into `.claude/skills/`. Keep `.agents/skills/` as the source of truth; do not edit the generated Claude copies directly.
