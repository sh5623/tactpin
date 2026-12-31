<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/lockup-dark.svg">
    <img src="brand/lockup.svg" width="352" alt="Tactpin">
  </picture>
</p>

# Teach one agent. Check the next.

“Put failed orders first, even when there are fewer.” Decide once whether this applies to one draft or every weekly report. Tactpin gives a second agent the approved instruction and checks whether its next report followed it.

[한국어](README.ko.md) · [Installation and commands](INSTALL.md) · [Migration and recovery in Korean](docs/personal.ko.md) · [Legacy 0.5](INSTALL-0.5.md)

## Try two answers in a disposable folder

Use Node.js 20+ and the complete 0.6 package. No API key or Git project is required.

```sh
node src/tactpin.mjs try
```

Two sample agents disagree on the same topic. One review settles it. The engine checks the order of two sample answers and removes the temporary workspace. It makes no model calls.

## Load the local plugin

After unpacking the local marketplace, use its absolute path in Claude Code.

```text
/plugin marketplace add /absolute/path/to/tactpin-plugin-0.6.1
/plugin install tactpin@tactpin-local
```

For Codex CLI, use `codex plugin marketplace add /absolute/path/to/tactpin-plugin-0.6.1` followed by `codex plugin add tactpin@tactpin-local`.

## Start with one job

Load the packaged Tactpin skill or give a trusted agent the full downloaded directory and ask it to follow [INSTALL.md](INSTALL.md).

> Set up Tactpin for weekly reports with this agent. Show me the folder and connection before applying changes.

Open `~/Tactpin/Start.md` in your editor. Begin with one editable work note. Records, shared decisions and imported source pages appear as needed. Include the hidden `.tactpin` directory in backups.

Connect an existing bot, provision a new local bot folder or keep working with just an agent. Multiple connections can share a host. Each has its own scope, roles and generation. Use a local skill, a supported project hook, the CLI or a [stdio MCP connection](INSTALL.md#stdio-mcp).

## What you can check

- See which instructions and assumptions a task used. Recheck affected drafts after a decision and keep stale results out of successful checks.
- Correct a standing decision or limit an exception to a single handoff. A repeated failure opens a single review for that topic.
- Check observed revisions, task results, expired evidence and owner corrections. A literal check cannot establish factual quality.
- Bring selected Markdown into a local reference library. Choose passages for publication or turn them into proposed instructions.

The host runs workers, owns permissions and handles schedules and messages. The engine never contacts a provider. Keep local files private. Separate credentials and an OS boundary are required for mutually untrusted processes.

[MIT](LICENSE)
