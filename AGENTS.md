# Working with Tactpin

When the user asks to try, install or connect Tactpin, follow [INSTALL.md](INSTALL.md) in the user's language. If they only shared the link, first clarify what they want. Preserve the working directory before downloading. Never install just because someone opened this repository.

Start with their chosen goal. Offer a disposable correction example, a personal Markdown folder without Git, or direct setup for a Git project. Use an explicit folder selected by the owner or the previewed default. Never adopt an existing vault root, import documents, enable a schedule or change a plugin silently. Distinguish an editable note from the approved excerpt. Show exactly what goes to the agent.

For a Git connection, choose the receiving coding tool separately from the bot mode. Ask for an existing bot folder only if selected. Check for competing startup providers. Keep existing delivery intact with manual mode when appropriate. Interview sync requires separate approval of the script, schedule and question scope. Never send a message or apply a preference just because a queue has an answer.

For development, read [the architecture](docs/architecture.md). Run `node --test test/*.test.mjs` and `node src/cli.mjs demo`. During concurrent edits, run both on a single reviewed tree with `node tools/verify.mjs TREE` and record its printed tree ID. Use `git write-tree` only after checking the staged files. Use disposable homes, isolated profiles and synthetic Git repositories and queues for all tests. Never commit private notes, registry files, backups or logs. Keep setup previews, installed runtime modules and recovery instructions consistent.

<!-- self-improvement:codex:start -->
## Self-improvement (Codex)
When running in Codex, use $self-improvement:si-improve for recurring, evidenced convention gaps. Use $self-improvement:si-archive for over-budget or named dead/duplicate rules. Keep runtime-only
instructions separate and shared rules in their canonical project documents.
Data: `docs/conventions/CHANGELOG.md`
Archive: `docs/conventions/archive/`
Format: index: §index · log unit: ### dated blocks · routing: §routing · archive: docs/conventions/archive/
Report "self-improvement: N items + where / none" (or the project’s existing marker).
The data file is shared with other runtimes. Never initialize a second history.
<!-- self-improvement:codex:end -->
