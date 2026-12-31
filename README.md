<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/lockup-dark.svg"><img src="brand/lockup.svg" width="248" alt="Tactpin"></picture></p>

# Teach it once. Check the next agent.

“Put failed orders first, even when there are fewer.” Tell Claude Code once. When Codex CLI takes the next weekly report, Tactpin supplies the rule you approved and checks the order of its answer.

[한국어](README.ko.md) · [See Tactpin](https://seungho-apps.vercel.app/tactpin) · **[Download v0.9.0](https://github.com/sh5623/tactpin/releases/tag/v0.9.0)** · [Install](INSTALL.md) · [How it works](docs/architecture.md) · [MIT](LICENSE)

[![The first report leads with seven slow searches. After one correction, a different agent puts the two failed orders first.](brand/handoff-en.svg)](#try-it-without-installing)

## Give your agent one request

Paste this into an agent that can work with local files. Start with one job, then choose what the next tool can read.

```text
Get Tactpin v0.9.0 from https://github.com/sh5623/tactpin and follow INSTALL.md.
If I already have a workspace, show me the upgrade plan before changing anything.
Otherwise, start with weekly reports and connect only this agent.
Show me the files and guidance before applying changes. Leave existing notes alone.
```

| Starting point | What to do |
|---|---|
| [Agent skill ZIP](https://github.com/sh5623/tactpin/releases/download/v0.9.0/tactpin-skill-v0.9.0.zip) | Keep the whole `tactpin/` folder, including the local engine in `src/`. |
| [Plugin marketplace ZIP](https://github.com/sh5623/tactpin/releases/download/v0.9.0/tactpin-plugin-0.9.0.zip) | [Register the extracted marketplace](INSTALL.md#pick-one-entry-point) in Claude Code or Codex CLI. |
| [Existing 0.6, 0.7 or 0.8 workspace](INSTALL.md#upgrade-from-06-07-or-08) | Back up the folder and preview a separate copy. Confirming on the original device switches its active registration. |

[Source ZIP](https://github.com/sh5623/tactpin/releases/download/v0.9.0/tactpin-v0.9.0.zip) · [SHA-256 checksums](https://github.com/sh5623/tactpin/releases/download/v0.9.0/SHA256SUMS.txt)

## What’s new in v0.9.0

Your refund window changes from 14 days to 30. Edit **one Markdown passage**. On their next lookup, your support bot and the agent drafting help articles both see 30 days. Tactpin keeps the private note explaining the change out of the response.

- **[Edit imported documents](docs/documents.md).** After review, use `make-editable` to work in `Shared/` without the old folder. Shared references update on the next read. Changed instructions pause for review by default. Choose `trusted` for automatic updates only if you trust every editor. Retired instructions stay on hold.
- **[Open the evidence from a startup brief](docs/brief.md#use-it-from-an-agent).** Run the printed command in the same profile and checkout to read approved passages without MCP. If the hook runs but cannot deliver guidance to a recognized checkout, it [tells the agent to stop](docs/routing8.md#when-guidance-is-missing).
- **[Recover an interrupted save](docs/recovery.md).** After a crash, retry the [memo](docs/inbox.md) from the same connection with the same content and `requestId`. Tactpin can reclaim a dead writer’s lock and finish the save without creating a second memo.
- **[Test a change before relying on it](docs/operations.md).** Use `lint` to find broken links and `usage` to count lookups and handoffs. Register questions with `cases`, give a fresh agent the questions from `eval`, then check its answers with `score`. Practice runs stay separate from real work.

For a date or time in a work note, select a [live block](docs/live.md). [Try changing the picnic time in the demo](https://seungho-apps.vercel.app/tactpin#example).

## Try it without installing

Use Node.js 20+ on macOS or Linux. If you already unpacked a ZIP, run the last two commands from the package root.

```sh
git clone --depth 1 --branch v0.9.0 https://github.com/sh5623/tactpin.git
cd tactpin
node src/tactpin.mjs --version
node src/tactpin.mjs try
```

Check for version `0.9.0`.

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

Open the folder in Obsidian, Orca or your editor. After import, `Sources/` keeps the originals. `Shared/` holds the documents you convert for editing. Review records live in `Records/`. Include the hidden `.tactpin/` ledger in backups.

- **Connect the tools you use.** Keep one agent, add a skill to an existing bot, or prepare a new local bot workspace. Even two bots on the same host have separate registrations.
- **Check the handoff.** Pin instructions and checks to the task. Revisit affected drafts after a change. Two consecutive failures on the same check pause retries for review.
- **Bring your Markdown.** Assign each page to work, keep conflicting passages on hold and test recovery before switching. Classifying a page never publishes its contents.

Your host runs workers, schedules jobs and sends messages. The engine checks explicit text conditions. Factual quality still needs review. Use separate OS permissions for mutually untrusted processes.

[CLI and MCP](INSTALL.md#stdio-mcp) · [Review an import](INSTALL.md#review-a-complete-library) · [0.5 recovery](INSTALL-0.5.md)
