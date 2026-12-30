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

> Install https://github.com/sh5623/tactpin here. Follow INSTALL.md, show me the exact changes and ask for one recurring preference.

Agents should start with [INSTALL.md](INSTALL.md). If the link arrives alone, first check whether the owner wants to install or inspect. Setup previews changes before applying them. Keep action approvals enabled. Preferences can reach the agent provider and its logs. Never store secrets or standing permissions.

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
git clone --depth 1 --branch v0.2.0 https://github.com/sh5623/tactpin.git
cd tactpin
node src/cli.mjs demo
```

Node 20+ and Git 2.35+ on macOS, Linux or WSL. The demo uses temporary checkouts and a disposable home. No API key, package installation or model call.

## What you get in 0.2

- **One private coordinator home.** Open `~/.tactpin/coordinator` in an agent host or direct an existing assistant to its instructions. The installer supplies the role, delegation and interview procedures. No bot account or server is created.
- **Project-scoped decisions.** Capture an observation or ask the owner about a correction. Review it, reject it, use it once, or approve it for that project. Exact duplicate proposals retain their sources.
- **Evidence-backed lessons.** Compare a reported fact with a local source line. Opt in to automatic publication from a specific trusted document. Other facts require review.
- **Worker checks.** Generate a current brief, keep acceptance checks out of the prompt and verify the actual answer. Failures become review items. Use your own host to run the worker.
- **Delivery diagnostics.** Compare an observed revision or exact session receipt with the current map. Use Claude's optional `--local` hook in isolated workspaces. Codex uses profile settings.

[Walk through a complete example](docs/delegation.md) · [Troubleshoot or upgrade](docs/architecture.md#recovery-and-updates)

## Boundaries

The runtime lives in `~/.local/share/tactpin/releases/0.2.0/`. Your personal files live in `~/.tactpin/`. Agent settings are backed up before changes. Profile mode keeps private notes out of source control. Local Claude mode also writes an ignored settings file in the chosen checkout and may add a local Git exclude.

Hook context is limited to 3,000 UTF-8 bytes. The CLI makes no network calls. Your agent can transmit the resulting text. Confirmation tokens compare reviewed changes and cannot prove human identity. Use trusted local agents and keep access controls in the systems that perform actions.

This preview supports one profile per agent in each home. Host trust is a human step. It includes no MCP server, automatic updates, remote execution service or transcript import.

Run `node --test test/*.test.mjs` with synthetic data to contribute. Omit private notes, settings and session logs from reports.

[Roadmap](docs/roadmap.md) · [Brand assets](brand/README.md) · [MIT](LICENSE)
