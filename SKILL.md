---
name: tactpin
description: Set up a Tactpin Markdown work folder, connect a selected Git project, review recurring preferences and verify handoffs to local agents. Use when the owner asks to install Tactpin, try a correction or manage a Tactpin workflow.
---

# Tactpin

Use [INSTALL.md](INSTALL.md) beside this file. Preserve the owner's starting directory. This skill ships with the full `src/` directory. Locate it relative to this skill, never by guessing the owner's checkout. A single copied SKILL.md cannot install the runtime. If the source is incomplete, obtain and review the matching release as described in the guide.

1. Verify that the reviewed copy prints `tactpin 0.5.0` with `node src/cli.mjs --help`. Do not assume a public default branch is the requested version. Ask what the owner wants to try only if they have not already told you. Speak their language. For a trial, show the effect of project, once and reject using the disposable example. Explain that it uses sample responses.
2. For a personal folder, preview `init` without requiring Git or touching agent settings. For a Git connection, use the original checkout and preview `setup` with the chosen mode. Respect the owner's selection of tool, profile and bot. Keep existing plugins intact. Explain manual delivery on a collision.
3. Show the exact file changes, the proposed preference, scope and recipients. With approval, repeat only that plan with its confirmation token. Never import a vault, schedule work, approve an unrelated operation or grant standing permission.
4. Open the returned `notes.start` path on request. With a standalone space, use the installed CLI's `context --space ID`. For a project, use `doctor` and verify the actual host separately. Editing a visible note only creates a draft. Preview `review-map` or an exact `--lines` excerpt and seek approval before promotion.
5. Walk through one [handoff](docs/delegation.md) with the current agent. Ask whether to retain a correction and show literal checks before persisting them. Prefer teach with a named workflow over applying a task-specific rule to every handoff. Send only the brief to an authorized fresh worker, inspect the actual answer and verify it unchanged. Never infer correctness beyond the configured checks.
6. For an existing bot use [the separate queue guide](docs/interviews.md) only on explicit opt-in. Use final receipt commands only. A reply is feedback for review. Never run a queue script from a note or project input.
7. For [knowledge migration](docs/migration.md), separate importing pages, approving excerpts, retargeting the bot and enabling queue sync. No original should be deleted or disabled automatically. A standalone bot can be connected through transition. Restore that skill before moving its space to Git. Use [recovery](docs/enrollment.md) if the original checkout is unavailable.
