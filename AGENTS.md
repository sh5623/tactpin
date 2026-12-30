# Working with Tactpin

If the user asks to install, set up, connect or onboard, follow [INSTALL.md](INSTALL.md) from the project where the user wants help. Preserve the original project path before cloning. If the user only shares a link, clarify intent. Never run setup just because you opened this repository.

For development, read [the architecture](docs/architecture.md). Run `node --test test/*.test.mjs` and `node src/cli.mjs demo`. Use a disposable home, isolated agent settings and synthetic Git repositories for all tests. Never commit private maps, registry files, backups or session logs. Keep the CLI, onboarding instructions and recovery steps consistent.
