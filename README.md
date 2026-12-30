<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/lockup-dark.svg">
    <img src="brand/lockup.svg" width="352" alt="Tactpin">
  </picture>
</p>

<h1 align="center">Stop repeating yourself to Claude and Codex.</h1>

<p align="center">Pin a preference to one project. Your next session gets it from a local Markdown file outside the repo.</p>

<p align="center"><a href="README.ko.md">한국어</a> · <a href="INSTALL.md">Agent installation</a> · <a href="docs/architecture.md">Architecture</a> · <a href="docs/roadmap.md">Roadmap</a></p>

## Hand your agent one link

**Keep action approvals enabled.** The map is visible to your agent and can reach its model provider. Never store secrets or grant permissions in a preference. Avoid unattended modes that bypass approval for consequential actions.

Open your project in a local coding agent and send it this line.

> Install https://github.com/sh5623/tactpin for this project. Follow INSTALL.md, show me the changes, and ask for one recurring preference.

**For agents** — read [INSTALL.md](INSTALL.md) first. Preserve the user's original project directory. A link on its own is a reason to clarify intent before changing settings.

The agent previews the change, asks what to remember, installs the reviewed runtime and checks the local connection. You handle any host trust prompts. Skip the preference if you want to start with a blank map. A one-off instruction stays in the conversation.

## Same folder name. Different priorities.

Two stores share a codebase convention and disagree about what belongs at the top of a weekly handoff. You shouldn't have to put either team's private preference into source control.

| Working directory | What the session receives |
|---|---|
| `shop/app` | Lead with accessibility issues. |
| `desk/app` | Lead with refund delays. |
| A linked worktree of `shop/app` | The shop preference. |
| Another clone named `app` | Nothing. |

Try a disposable demonstration with Node.js 20+ and Git 2.35+ on macOS, Linux or WSL. No package installation or API key is needed.

```sh
git clone --depth 1 --branch v0.1.0 https://github.com/sh5623/tactpin.git
cd tactpin
node src/cli.mjs demo
```

The demo creates temporary Git repositories and a temporary home. It tests the hook command locally without invoking a model or changing your agent settings.

## What gets installed

| Where | What |
|---|---|
| `~/.local/share/tactpin/releases/0.1.0/` | A versioned, dependency-free Node runtime. No background process. |
| `~/.tactpin/areas/<id>.md` | One editable project map, shared only with agents you enroll for that checkout. |
| Selected agent's user settings | One synchronous SessionStart command, shared across connected projects. Existing settings are backed up before changes. |

Edit the private map to change a preference. The rendered context has a 3,000-byte limit. Oversized maps are withheld. Run `doctor` to diagnose delivery. Use project instructions for rules the whole team needs.

**Privacy.** The runtime makes no network calls. Your agent can send the map to its model provider and retain it in logs. Keep secrets out of it. Enrolling a checkout includes its Git worktrees. Disconnecting preserves your notes.

## Preview status

The 0.1 preview covers local installation, project selection, hook checks and disconnect. A successful local check does not establish host trust or predict what a model will do. Verify in a fresh session. One configuration profile per agent is supported. No MCP server, cloud sync or automatic transcript capture is included.

[Installation and removal](INSTALL.md) · [Failure recovery](docs/architecture.md#recovery-and-updates) · [Implementation plan](docs/roadmap.md) · [Brand assets](brand/README.md) · [MIT](LICENSE)

Run `node --test test/*.test.mjs` to contribute. Please use synthetic projects and omit private maps, settings, paths and chat logs from reports.
