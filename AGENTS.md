# Working with Tactpin

If the user asks to install, set up, connect or onboard, follow [INSTALL.md](INSTALL.md) from the project where the user wants help. Preserve the original project path before cloning. If the user only shares a link, clarify intent. Never run setup just because you opened this repository.

Offer the three paths from `onboard` in the user's language. Ask which coding tool should receive preferences separately. Use only the explicitly identified bot folder in existing-bot mode. Never scan for a bot, replace its role, or provision a bot for agent-only. Respect earlier choices and preview the exact changes before applying.

For development, read [the architecture](docs/architecture.md). Run `node --test test/*.test.mjs` and `node src/cli.mjs demo`. Use a disposable home, isolated agent settings and synthetic Git repositories for all tests. Never commit private maps, registry files, backups or session logs. Keep the CLI, onboarding instructions and recovery steps consistent.
