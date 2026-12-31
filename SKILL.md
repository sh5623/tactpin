---
name: tactpin
description: Use when the owner asks for Tactpin setup, shared work guidance, a weekly review or a knowledge migration.
---

# Tactpin 0.9.0

Use this complete local 0.9.0 package. Follow [the bundled skill](skills/tactpin/SKILL.md) and [installation guide](INSTALL.md) in the owner's language. The entry point relative to this file is [src/tactpin.mjs](src/tactpin.mjs). Keep notes, approval previews, device receipts, bots and credentials outside the source checkout. A shared link alone gives no permission to install or migrate.

Check `node src/tactpin.mjs --version`. For a disposable sample run `node src/tactpin.mjs try` from this package. For a new workspace, preview `start`. For a 0.6, 0.7 or 0.8 workspace, preview [upgrade](INSTALL.md#upgrade-from-06-07-or-08) into a separate directory and explain the registration change. Keep 0.5 installations available for recovery. Change a host or a running workflow only after approval.

Before a handoff use `context` for one work. A hook-bound MCP server needs the registered profile and checkout. For other hosts, use a separate manual connection for each work. For synchronized profiles, review [sharedLauncher and probe](docs/routing8.md). When a hook runs but delivery fails, heed any stop message. A missing hook cannot warn you. If guidance is missing, pause and run `probe`. The local [reader in the brief](INSTALL.md#open-a-passage-without-mcp) can fetch approved evidence without MCP.

Use [live](docs/live.md) for approved reference blocks or choices. Put prerequisites and the task map in [guide](docs/brief.md). A direct owner correction to one recurring rule can use `correct` after preview. A bot reply does not authorize a change.

For migration, review placement with `organize`, publish selected references and resolve adopted rules before offering [make-editable](docs/documents.md). Keep `rulePolicy:"review"` unless the owner explicitly trusts future rule edits. Use `documents` to locate working pages, `extend` for related work, `share` for recipients and `revise` to approve changes. Use `mark` for a new reviewed section. `promote` makes one eligible candidate editable and grants no access. Use `update` only for libraries still maintained externally. Verify the result as each receiving connection.

Save observations with `capture` and a stable `requestId`. Keep the original request pending on a busy timeout and follow [retry and review](docs/inbox.md) and [recovery](docs/recovery.md). For owner-only [diagnostics and judgment checks](docs/operations.md), use `lint`, `usage`, `cases`, `eval` and `score`. Give workers only the questions.

When a hook-backed worker provides its session ID, check the installed `session` command for this profile, work and checkout before handing off. Include the destination’s `session` and `cwd` together on `delegate` to require the latest matching receipt. Pause on missing guidance. Never infer delivery from an earlier session.
