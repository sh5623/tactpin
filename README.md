<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/lockup-dark.svg"><img src="brand/lockup.svg" width="248" alt="Tactpin"></picture></p>

# Teach it once. Check the next agent.

“Put failed orders first, even when there are fewer.” Tell Claude Code once. When Codex CLI takes the next weekly report, Tactpin supplies the rule you approved and checks the order of its answer.

[한국어](README.ko.md) · **[Download v0.6.1](https://github.com/sh5623/tactpin/releases/tag/v0.6.1)** · [Install](INSTALL.md) · [How it works](docs/architecture.md) · [MIT](LICENSE)

[![The first report leads with seven slow searches. After one correction, a different agent puts the two failed orders first.](brand/handoff-en.svg)](#try-it-without-installing)

## Give your agent one request

Copy this into your agent. Start with one job, with or without a Git project or bot.

```text
Use https://github.com/sh5623/tactpin at v0.6.1 and follow INSTALL.md to set up Tactpin.
Start with weekly reports and connect only this agent.
Show me the files and instructions before applying changes. Leave existing notes alone.
```

| Start here | What you get |
|---|---|
| [Agent skill](https://github.com/sh5623/tactpin/releases/download/v0.6.1/tactpin-skill-v0.6.1.zip) | Unzip the complete `tactpin/` folder into your host's skills directory. It includes the engine and instructions. |
| [Plugin marketplace](https://github.com/sh5623/tactpin/releases/download/v0.6.1/tactpin-plugin-0.6.1.zip) | Add the extracted top-level folder in Claude Code or Codex CLI. [Installation commands](INSTALL.md#pick-one-entry-point) |
| [Tagged source](https://github.com/sh5623/tactpin/tree/v0.6.1) | Inspect the code or configure the CLI yourself. [Checksums](https://github.com/sh5623/tactpin/releases/download/v0.6.1/SHA256SUMS.txt) |

## Try it without installing

Use Node.js 20+ on macOS or Linux.

```sh
git clone --depth 1 --branch v0.6.1 https://github.com/sh5623/tactpin.git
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
└── Work/
    └── Weekly report.md
```

Open it in Obsidian, Orca or your editor. Edit the notes freely. Choose which passages become references or instructions. Shared decisions, imported sources and verification records appear as you use them. Include the hidden `.tactpin` ledger in backups.

- **Connect the tools you use.** Keep one agent, add a skill to an existing bot, or prepare a new local bot workspace. Even two bots on the same host have separate registrations.
- **Check the handoff.** Pin instructions and checks to the task. Revisit affected drafts after a change. Two consecutive failures on the same check pause retries for review.
- **Bring your Markdown.** Assign each page to work, keep conflicting passages on hold and test recovery before switching. Classifying a page never publishes its contents.

Your host runs workers, schedules jobs and sends messages. The engine checks explicit text conditions. Factual quality still needs review. Use separate OS permissions for mutually untrusted processes.

[CLI and MCP](INSTALL.md#stdio-mcp) · [Review an import](INSTALL.md#review-a-complete-library-in-061) · [0.5 recovery](INSTALL-0.5.md)
