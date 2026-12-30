<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/lockup-dark.svg">
    <img src="brand/lockup.svg" width="352" alt="Tactpin">
  </picture>
</p>

<h1 align="center">Stop repeating yourself to Claude and Codex.</h1>

<p align="center">Give each Git project its own preferences. Delegate work, check what came back, and keep only the corrections you approve.</p>

<p align="center"><a href="README.ko.md">한국어</a> · <a href="INSTALL.md">Install</a> · <a href="docs/delegation.md">Delegate</a> · <a href="docs/architecture.md">Architecture</a></p>

## Send your agent one link

In a trusted project, ask a local coding agent:

> Install https://github.com/sh5623/tactpin here. Follow INSTALL.md, help me choose what to connect, and show me the changes first.

Agents should start with [INSTALL.md](INSTALL.md). If the link arrives alone, first check whether the owner wants to install or inspect. Setup previews changes before applying them. Keep action approvals enabled. Preferences can reach the agent provider and its logs. Never store secrets or standing permissions.

## How should Tactpin connect this project?

| Your setup | Choose | What changes |
|---|---|---|
| You already delegate to a bot like an Orca bot | **Add one skill to an existing bot** · `existing-bot` | One scoped Markdown skill in the bot folder you select. Its role, memory, schedules and other skills stay in place. |
| You want a separate assistant to handle delegation | **Create a local folder for a new bot** · `new-bot` | A private local folder with a role, project skill and handoff procedures. Open it in your host. |
| You talk directly to a coding agent | **Connect only Claude Code or Codex CLI** · `agent-only` | Project preferences and the selected hook. No bot folder is created or edited. |

Then choose **Claude Code** or **Codex CLI** to receive the project preferences. You can use the same coding tool with or without a bot. For an existing bot, choose its private folder outside Git containing `SOUL.md`, `AGENTS.md` or `CLAUDE.md`. No option creates an online account or runs a background service.

## The same handoff in two projects

| Where the worker starts | What it gets |
|---|---|
| `shop/app` | Lead with keyboard accessibility issues. |
| `desk/app` | Lead with refund delays. |
| A worktree of `shop/app` | The shop preference. |
| Another clone also named `app` | Nothing until enrolled. |

An exception for today's meeting is consumed by one handoff. When a recurring rule changes, Tactpin can detect an old session revision, flag an outdated answer and prepare a new handoff. It does not change the memory of a running agent.

## Try it without installing

```sh
git clone --depth 1 --branch v0.3.0 https://github.com/sh5623/tactpin.git
cd tactpin
node src/cli.mjs onboard
node src/cli.mjs demo
```

Node 20+ and Git 2.35+ on macOS, Linux or WSL. The demo uses temporary checkouts and a disposable home. No API key, package installation or model call.

For an interactive setup in your terminal, run `node src/cli.mjs onboard --project /absolute/path/to/your/project`. The wizard shows the exact changes. Press Enter instead of typing `APPLY` to cancel.

## What you get in 0.3

- **Optional bot integration.** Load the installed skill in your existing bot or open `~/.tactpin/coordinator` if you chose a new workspace. Direct users can skip bots entirely.
- **Project-scoped decisions.** Capture an observation or ask the owner about a correction. Review it, reject it, use it once, or approve it for that project. Exact duplicate proposals retain their sources.
- **Evidence-backed lessons.** Compare a reported fact with a local source line. Opt in to automatic publication from a specific trusted document. Other facts require review.
- **Worker checks.** Generate a current brief, keep acceptance checks out of the prompt and verify the actual answer. Failures become review items. Use your own host to run the worker.
- **Delivery diagnostics.** Compare an observed revision or exact session receipt with the current map. Use Claude's optional `--local` hook in isolated workspaces. Codex uses profile settings.

[Walk through a complete example](docs/delegation.md) · [Troubleshoot or upgrade](docs/architecture.md#recovery-and-updates)

## Boundaries

The runtime lives in `~/.local/share/tactpin/releases/0.3.0/`. Your personal files live in `~/.tactpin/`. Agent settings are backed up before changes. Profile mode keeps private notes out of source control. Local Claude mode also writes an ignored settings file in the chosen checkout and may add a local Git exclude.

Hook context is limited to 3,000 UTF-8 bytes. The CLI makes no network calls. Your agent can transmit the resulting text. Confirmation tokens compare reviewed changes and cannot prove human identity. Use trusted local agents and keep access controls in the systems that perform actions.

This preview supports one profile per agent in each home. Host trust is a human step. It includes no MCP server, automatic updates, remote execution service or transcript import.

Run `node --test test/*.test.mjs` with synthetic data to contribute. Omit private notes, settings and session logs from reports.

[Roadmap](docs/roadmap.md) · [Brand assets](brand/README.md) · [MIT](LICENSE)
