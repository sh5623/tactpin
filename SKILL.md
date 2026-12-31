---
name: tactpin
description: Use when the owner asks for Tactpin setup, shared work guidance, a weekly review or a knowledge migration.
---

# Tactpin 0.7.0

Use the complete local package. Follow [the bundled skill](skills/tactpin/SKILL.md) and [installation guide](INSTALL.md) in the owner's language. The entry point relative to this file is [src/tactpin.mjs](src/tactpin.mjs). Keep notes, approval previews, device receipts, bots and credentials outside the source checkout. A shared link alone gives no permission to install or migrate.

Check `node src/tactpin.mjs --version`. For a disposable sample run `node src/tactpin.mjs try` from this package. For a new workspace, preview `start`. For a 0.6 workspace, preview `upgrade` into a separate directory and explain the registration change. Keep 0.5 installations available for recovery. Change a host or a running workflow only after approval.

Use `context` for a specific work before a handoff. Save findings privately with `capture` and follow [weekly review](docs/inbox.md). For an imported library, use `update` and recheck the final approved passages in each receiving connection.
