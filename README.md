<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/lockup-dark.svg"><img src="brand/lockup.svg" width="248" alt="Tactpin"></picture></p>

# Teach it once. Check the next agent.

“Put failed orders first, even when there are fewer.” Tell Claude Code once. When Codex CLI takes the next weekly report, Tactpin supplies the rule you approved and checks the order of its answer.

[한국어](README.ko.md) · **[Install the local v0.8.0 package](INSTALL.md)** · [How it works](docs/architecture.md) · [MIT](LICENSE)

[![The first report leads with seven slow searches. After one correction, a different agent puts the two failed orders first.](brand/handoff-en.svg)](#try-it-without-installing)

## Give your agent one request

Unpack one complete v0.8.0 package. Give your agent the folder and this request.

```text
Use this local Tactpin v0.8.0 package and follow INSTALL.md.
Check for an existing installation first. Start with weekly reports and connect only this agent.
Show me the files and instructions before applying changes. Leave existing notes alone.
```

| Starting point | What to use |
|---|---|
| [Source or skill](SKILL.md) | Keep the whole package together, including the local engine in `src/`. |
| [Plugin marketplace](INSTALL.md#pick-one-entry-point) | Register the extracted marketplace directory in Claude Code or Codex CLI. |
| [Existing 0.6 or 0.7 workspace](INSTALL.md#upgrade-from-06-or-07) | Preview a copy into a separate, unused directory. Check the copy and reconnect tools explicitly. |

## Try it without installing

Use Node.js 20+ on macOS or Linux. Run these commands from the package root. For a marketplace package, use its `plugins/tactpin/` directory.

```sh
node src/tactpin.mjs --version
node src/tactpin.mjs try
```

Check for version `0.8.0`.

Two sample agents disagree. One question settles the order. The demo checks two sample reports and returns `failed` for the reversed answer and `passed` for the corrected one. It removes its temporary folder on exit. No model call or API key is needed.

| Your choice | This report | Next week's agent |
|---|---|---|
| Use once | Failed orders first | Back to volume |
| Keep for this work | Failed orders first | Failed orders first |
| Keep the old rule | By volume | By volume |

## Your work lives in a folder you own

```text
~/Tactpin/
├── Start.md
├── Inbox/
│   └── README.md
└── Work/
    └── Weekly report.md
```

Open the folder in Obsidian, Orca or your editor. Keep the hidden `.tactpin` ledger in backups.

- **Edit a meeting time once.** Mark a short passage as a [live reference](docs/live.md). On the next request, connected tools for this work read the saved value. Surrounding notes stay private.
- **Give the next agent a map.** A [task guide](docs/brief.md) points to the right evidence and puts essential conditions in the startup brief. Check the registered checkout with [probe](docs/routing8.md#check-a-route).
- **Save an observation.** Use [capture](docs/inbox.md) with a unique request ID. A retry can recover the existing memo. Decide later whether it should become a rule.

- **Connect the tools you use.** Keep one agent, add a skill to an existing bot, or prepare a new local bot workspace. Even two bots on the same host have separate registrations.
- **Check the handoff.** Pin instructions and checks to the task. Revisit affected drafts after a change. Two consecutive failures on the same check pause retries for review.
- **Bring your Markdown.** Assign each page to work, keep conflicting passages on hold and test recovery before switching. Classifying a page never publishes its contents.

Your host runs workers, schedules jobs and sends messages. The engine checks explicit text conditions. Factual quality still needs review. Use separate OS permissions for mutually untrusted processes.

[CLI and MCP](INSTALL.md#stdio-mcp) · [Review an import](INSTALL.md#review-a-complete-library) · [0.5 recovery](INSTALL-0.5.md)
