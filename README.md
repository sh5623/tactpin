<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/lockup-dark.svg">
    <img src="brand/lockup.svg" width="352" alt="Tactpin">
  </picture>
</p>

<h1 align="center">Teach one agent. Check the next.</h1>

<p align="center">Keep work notes in a folder you own. Choose which corrections reach Claude Code or Codex CLI and check whether the next answer followed them.</p>

<p align="center"><a href="README.ko.md">한국어</a> · <a href="INSTALL.md">Installation</a> · <a href="docs/delegation.md">First handoff</a> · <a href="docs/architecture.md">How it works</a></p>

## One correction, two different outcomes

Your assistant puts six slow searches above one failed order. You say **“Put order failures first, even when there are fewer.”** How long should that correction last?

| Choice | Next report | Following report |
|---|---|---|
| Keep for this work | Order failures first | Order failures first |
| Use once | Order failures first | Original order |
| Skip | Original order | Original order |

Try all three with the local demo. It runs the review and verification code against sample answers. The first example also submits a reversed report so you can see the failed check. No API key, model call, Git project or package installation is required.

```sh
node src/cli.mjs try
node src/cli.mjs try --scope once
node src/cli.mjs try --scope reject
```

Use Node.js 20+ on macOS, Linux or WSL. Download this repository as a ZIP and unpack it, or use a reviewed Git checkout. Run the commands from its top level. Git 2.36+ is required to connect a repository.

## Start with your agent

Send your local agent this request from any folder.

> Set up my reviewed Tactpin 0.5.0 package for my work notes. Check the version before starting. Read INSTALL.md, show me a sample correction and preview my folder before saving. Let me try it with you.

For a GitHub install, check the [published tags](https://github.com/sh5623/tactpin/tags) first. Already in a project? Ask **“Connect Tactpin to this project”** and keep the original checkout selected. The [Tactpin skill](SKILL.md) and the [manual setup](INSTALL.md) use the same local CLI.

### Or start in your terminal

```sh
node src/cli.mjs onboard --interactive
```

Choose **Try a sample**, **Create a personal work folder**, or **Connect my project**. Review the changes and type `APPLY` to save. Press Enter at confirmation to cancel. Run `onboard` without flags for the machine-readable choices.

## Open your work folder

Open the returned **`notes.start`** (usually `~/Tactpin/Start.md`) in Finder, Orca, Obsidian or any Markdown editor. Use `--folder /absolute/path/to/your/notes` at first setup for another dedicated location. When a folder is occupied, setup suggests another path. No Obsidian plugin is required.

```text
Tactpin/
├── Start.md            Work index and next steps
├── areas/desk.md       Write your own preferences and longer notes here
├── inbox/Notes.md      Draft questions that stay out of agent prompts
└── review/
    ├── desk.md         Approved text and a summary for this work
    ├── judgment/       Decisions, exceptions and withdrawals
    ├── lessons/        Reviewed facts
    ├── loops/          Open questions and bot replies awaiting review
    └── evals/          Handoff checks
```

Keep editing the full note. Ask your agent to preview changes with `review-map` and approve the full text or a line selection. Only the approved excerpt and reviewed rules go into the 3,000-byte context budget. Your last approved version stays active while you edit. Tactpin preserves edits to generated pages and reports conflicts. [Review a long note](INSTALL.md#review-a-long-note)

## Connect when you need it

| Your situation | What Tactpin does |
|---|---|
| I work outside Git | `init` creates a folder and a standalone space. Your agent can use `context`, `delegate` and `verify` with `--space desk`. |
| I already have a bot | Adds one project skill to the local bot folder you choose. Its role, memory, other skills and schedule stay in place. |
| I want a new bot workspace | Creates a local folder with a role and delegation procedures. Open it in your agent host. |
| I work directly in Claude Code or Codex CLI | Connects the coding tool and leaves bot files alone. |

Reuse the same ID when attaching a standalone space to its first Git project. Choose **one** startup provider. Keep existing startup behavior with [manual delivery](docs/routing.md) or use automatic delivery in the absence of competing hooks. For an existing bot, [interview sync](docs/interviews.md) is separately opt-in. It routes questions to a compatible queue and brings replies back for review.

## Bring your existing wiki

[Move a Markdown library](docs/migration.md) into the visible `knowledge/` folder. Review the shared map and the selected area before using them. Connect an existing assistant to a standalone space even without Git. Repoint existing references only after a separate preview, keep a rollback copy and retire the prior provider only after verifying the new one.

The last Git disconnect restores standalone access. Expired bot commands stop working when a checkout moves. [Recover a missing project or upgrade 0.4](docs/enrollment.md).

## What gets checked?

A correction can include explicit checks for wording, presence, omissions and order. Use `teach` to scope a correction to a named workflow. A report can require an order without affecting a time-off request. Approving an unscoped decision applies it across that work. A one-time decision expires after one brief. A changed revision invalidates stale work. Verify the worker's actual answer and inspect failures in your review page. These literal checks cannot establish factual accuracy. [Walk through an example](docs/delegation.md)

## Privacy and control

- Your editable folder can be synced by other software. Check the destination first. Keep credentials, access grants and sensitive data out of notes and checks.
- Tactpin keeps the private ledger, approval snapshots and profile registry under `~/.tactpin/`. The installed CLI lives in `~/.local/share/tactpin/releases/0.5.0/`. You can remove the downloaded source once installed.
- The core runs locally. Your agent can send context to its provider. An approved queue integration runs local code you choose. You decide whether to start polling or configure a scheduler.
- [Disconnect or upgrade](docs/architecture.md#recovery-and-updates) before changing an earlier setup. Existing personal knowledge requires an explicit import.

[Roadmap](docs/roadmap.md) · [Brand assets](brand/README.md) · [MIT](LICENSE)
