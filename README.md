<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/lockup-dark.svg"><img src="brand/lockup.svg" width="248" alt="Tactpin"></picture></p>

# Teach it once. Check the next agent.

“Put failed orders first, even when there are fewer.” Tell Claude Code once. When Codex CLI takes the next weekly report, Tactpin supplies the rule you approved and checks the order of its answer.

[한국어](README.ko.md) · [See Tactpin](https://seungho-apps.vercel.app/tactpin) · **[Download v0.7.0](https://github.com/sh5623/tactpin/releases/tag/v0.7.0)** · [Install](INSTALL.md) · [How it works](docs/architecture.md) · [MIT](LICENSE)

[![The first report leads with seven slow searches. After one correction, a different agent puts the two failed orders first.](brand/handoff-en.svg)](#try-it-without-installing)

## Give your agent one request

Copy this into your agent. Start with one job, with or without a Git project or bot.

```text
Set up Tactpin v0.7.0 from https://github.com/sh5623/tactpin following INSTALL.md.
Start with weekly reports and connect only this agent.
Show me the files and instructions before applying changes. Leave existing notes alone.
```

| Start here | What you get |
|---|---|
| [Agent skill ZIP](https://github.com/sh5623/tactpin/releases/download/v0.7.0/tactpin-skill-v0.7.0.zip) | Use the entire `tactpin/` folder from the skill ZIP, including the local engine. |
| [Plugin marketplace ZIP](https://github.com/sh5623/tactpin/releases/download/v0.7.0/tactpin-plugin-0.7.0.zip) | Register the extracted marketplace directory in Claude Code or Codex CLI. |
| [Migrate](INSTALL.md#upgrade-from-06) | Review an earlier 0.6 workspace in a new directory before switching. |

[Source ZIP](https://github.com/sh5623/tactpin/releases/download/v0.7.0/tactpin-v0.7.0.zip) · [SHA-256 checksums](https://github.com/sh5623/tactpin/releases/download/v0.7.0/SHA256SUMS.txt)

## Try it without installing

Use Node.js 20+ on macOS or Linux.

```sh
git clone --depth 1 --branch v0.7.0 https://github.com/sh5623/tactpin.git
cd tactpin
node src/tactpin.mjs try
```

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

Capture observations in `Inbox/`. During [weekly review](docs/inbox.md), choose which observations to turn into proposals. See `Sources/`, `Records/` and `Shared/` as work accumulates.

Open it in Obsidian, Orca or your editor. Edit the notes freely. Choose which passages become references or instructions. Shared decisions, imported sources and verification records appear as you use them. Include the hidden `.tactpin` ledger in backups.

- **Connect the tools you use.** Keep one agent, add a skill to an existing bot, or prepare a new local bot workspace. Even two bots on the same host have separate registrations.
- **Check the handoff.** Pin instructions and checks to the task. Revisit affected drafts after a change. Two consecutive failures on the same check pause retries for review.
- **Bring your Markdown.** Assign each page to work, keep conflicting passages on hold and test recovery before switching. Classifying a page never publishes its contents.

Your host runs workers, schedules jobs and sends messages. The engine checks explicit text conditions. Factual quality still needs review. Use separate OS permissions for mutually untrusted processes.

[CLI and MCP](INSTALL.md#stdio-mcp) · [Review an import](INSTALL.md#review-a-complete-library) · [0.5 recovery](INSTALL-0.5.md)
