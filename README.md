<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/lockup-dark.svg"><img src="brand/lockup.svg" width="248" alt="Tactpin"></picture></p>

# Teach it once. Check the next agent.

“Put failed orders first, even when there are fewer.” Tell Claude Code once. When Codex CLI takes the next weekly report, Tactpin supplies the rule you approved and checks the order of its answer.

[한국어](README.ko.md) · [See Tactpin](https://seungho-apps.vercel.app/tactpin) · **[Download v0.8.0](https://github.com/sh5623/tactpin/releases/tag/v0.8.0)** · [Install](INSTALL.md) · [How it works](docs/architecture.md) · [MIT](LICENSE)

[![The first report leads with seven slow searches. After one correction, a different agent puts the two failed orders first.](brand/handoff-en.svg)](#try-it-without-installing)

## Give your agent one request

Paste this into an agent that can work with local files. Start with one job, then choose what the next tool can read.

```text
Get Tactpin v0.8.0 from https://github.com/sh5623/tactpin and follow INSTALL.md.
If I already have a workspace, show me the upgrade plan before changing anything.
Otherwise, start with weekly reports and connect only this agent.
Show me the files and guidance before applying changes. Leave existing notes alone.
```

| Starting point | What to do |
|---|---|
| [Agent skill ZIP](https://github.com/sh5623/tactpin/releases/download/v0.8.0/tactpin-skill-v0.8.0.zip) | Keep the whole `tactpin/` folder, including the local engine in `src/`. |
| [Plugin marketplace ZIP](https://github.com/sh5623/tactpin/releases/download/v0.8.0/tactpin-plugin-0.8.0.zip) | [Register the extracted marketplace](INSTALL.md#pick-one-entry-point) in Claude Code or Codex CLI. |
| [Existing 0.6 or 0.7 workspace](INSTALL.md#upgrade-from-06-or-07) | Back up the folder and preview a separate copy. Confirming on the original device switches its active registration. |

[Source ZIP](https://github.com/sh5623/tactpin/releases/download/v0.8.0/tactpin-v0.8.0.zip) · [SHA-256 checksums](https://github.com/sh5623/tactpin/releases/download/v0.8.0/SHA256SUMS.txt)

## What’s new in v0.8.0

The picnic moved from 10 AM to 2 PM. Edit the [live block](docs/live.md) in your meeting note and save. The next agent reads the new time on its next request. The rest of your note stays private. [Try changing the time in the demo](https://seungho-apps.vercel.app/tactpin#example).

- **Give each job a [task guide](docs/brief.md).** Keep prerequisites visible and point to the right evidence. Long briefs show what was omitted and how to retrieve it.
- **Keep projects independent.** A hook conflict in one checkout leaves unrelated projects running. Use the [shared launcher and route diagnostics](docs/routing8.md) when Orca synchronizes settings across profiles.
- **Collect [notes from several agents](docs/inbox.md).** Tactpin retries busy writes. Reuse the same request ID after an interrupted response to avoid a duplicate.

## Try it without installing

Use Node.js 20+ on macOS or Linux. If you already unpacked a ZIP, run the last two commands from the package root.

```sh
git clone --depth 1 --branch v0.8.0 https://github.com/sh5623/tactpin.git
cd tactpin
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

- **Connect the tools you use.** Keep one agent, add a skill to an existing bot, or prepare a new local bot workspace. Even two bots on the same host have separate registrations.
- **Check the handoff.** Pin instructions and checks to the task. Revisit affected drafts after a change. Two consecutive failures on the same check pause retries for review.
- **Bring your Markdown.** Assign each page to work, keep conflicting passages on hold and test recovery before switching. Classifying a page never publishes its contents.

Your host runs workers, schedules jobs and sends messages. The engine checks explicit text conditions. Factual quality still needs review. Use separate OS permissions for mutually untrusted processes.

[CLI and MCP](INSTALL.md#stdio-mcp) · [Review an import](INSTALL.md#review-a-complete-library) · [0.5 recovery](INSTALL-0.5.md)
