---
name: tactpin
description: Use when the owner asks for Tactpin setup, shared work guidance, a weekly review or a knowledge migration.
---

# Tactpin 0.8.0

Use this complete local 0.8.0 package. Follow [the bundled skill](skills/tactpin/SKILL.md) and [installation guide](INSTALL.md) in the owner's language. The entry point relative to this file is [src/tactpin.mjs](src/tactpin.mjs). Keep notes, approval previews, device receipts, bots and credentials outside the source checkout. A shared link alone gives no permission to install or migrate.

Check `node src/tactpin.mjs --version`. For a disposable sample run `node src/tactpin.mjs try` from this package. For a new workspace, preview `start`. For a 0.6 or 0.7 workspace, preview `upgrade` into a separate directory and explain the registration change. Keep 0.5 installations available for recovery. Change a host or a running workflow only after approval.

Before a handoff use `context` for one work. A hook-bound MCP server needs the registered profile and checkout. For other hosts, use a separate manual connection for each work. For synchronized profiles, review [sharedLauncher and probe](docs/routing8.md).

Use [live](docs/live.md) for approved reference blocks or choices. Put prerequisites and the task map in [guide](docs/brief.md). A direct owner correction to one recurring rule can use `correct` after preview. A bot reply does not authorize a change.

Save observations with `capture` and a stable `requestId`. Keep the original request pending on a busy timeout and follow [retry and review](docs/inbox.md). For imported sources, preview `update`, compare preserved and suspended selections, and retrieve the final passages as each receiving connection.
