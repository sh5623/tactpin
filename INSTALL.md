# Install Tactpin 0.3

Use this guide from a trusted, local Claude Code or Codex CLI session on macOS, Linux or WSL. You need Node.js 20+ and Git 2.35+. No npm install or background service is required.

## 1. Ask what the owner wants to connect

If the owner shared a link without a request, first ask if they want to install or inspect. If they asked to install, go straight to the three choices below. Speak in their language. Do not ask for information already provided. Never pick a bot or a mode by scanning the computer.

> **How should Tactpin connect this project?**
>
> 1. **Add one skill to an existing bot.** Give a bot you already use one skill for this project. Keep its identity, memory, schedules and other skills.
> 2. **Create a local folder for a new bot.** Create a private local folder with role instructions and delegation skills. Open that folder in an agent host. This does not create a hosted account or start a service.
> 3. **Connect only Claude Code or Codex CLI.** Load project preferences in Claude Code or Codex CLI. Leave all bot folders alone.
>
> Which coding tool should Tactpin connect? Claude Code or Codex CLI?

A bot is an assistant that coordinates work. The coding tool is the program that receives preferences when a session starts. A bot can use the same program as a worker. In every mode choose one coding tool at a time.

한국어 질문 예시

> **이 프로젝트를 어떻게 연결할까요?**
>
> 1. **기존 봇에 스킬 1개 추가** — 쓰던 봇의 역할과 기억을 유지하고 프로젝트별 스킬 하나를 추가합니다.
> 2. **새 봇용 로컬 작업 폴더 만들기** — 위임과 검토 절차를 담은 로컬 폴더를 만듭니다. 계정 생성이나 봇 실행은 사용 중인 앱에서 합니다.
> 3. **Claude Code 또는 Codex CLI만 연결** — 봇 폴더를 건드리지 않고 프로젝트 기준을 불러옵니다.
>
> 어느 코딩 도구를 연결할까요? Claude Code와 Codex CLI 중에서 선택하세요.

**Only for option 1**, ask for the absolute path of the bot's existing home. Explain that the folder must contain a regular SOUL.md, AGENTS.md or CLAUDE.md. A bot name, email or chat link alone cannot identify the folder. Support local bots that can load a Markdown skill or read a file by path. Do not ask for API keys. Do not select an existing bot as a test fixture.

## 2. Check the project and source

Capture the original checkout **before** downloading. If the working directory is a bot home or has no Git repository, ask which existing project to use. Never register the engine or bot home as the target. Use the owner's chosen profile, one per agent. Identify the repository before offering a short local ID of 1–48 lowercase letters, digits or hyphens, starting with a letter or digit.

```sh
original="$(pwd -P)"
project="$(git -C "$original" rev-parse --show-toplevel)"
tmp="$(mktemp -d)"
git clone --depth 1 --branch v0.3.0 --single-branch https://github.com/sh5623/tactpin.git "$tmp/engine"
git -C "$tmp/engine" rev-parse HEAD
cli="$tmp/engine/src/cli.mjs"
```

Stop on any failure. Review the owner, release, revision and code before running it. Reuse an already reviewed clean checkout of this version if available. A tag alone is not a signature. If upgrading, see [recovery and upgrades](docs/architecture.md#recovery-and-updates).

To show the choices as JSON without touching files, run `node "$cli" onboard --lang en` or `node "$cli" onboard --lang ko`. Owners using a terminal directly can instead run `node "$cli" onboard --project "$project" --lang ko` and follow the prompts. The wizard writes only when the owner types `APPLY`. Programmatic installs use the commands below.

## 3. Prepare the chosen connection

Ask for one recurring preference or let the owner skip it. Never store a one-time exception in setup. Reject secrets, credentials, standing permissions and authority to bypass checks. Keep action approvals enabled.

Use an absolute project path and exactly one mode. The examples show **previews**. Substitute the chosen ID and coding tool. Read a path such as `bot_home` from the owner's answer as data, never shell syntax.

```sh
agent=claude
id=shop
# 1. Only after the owner identified a specific existing bot folder
node "$cli" setup --project "$project" --agent "$agent" --id "$id" --mode existing-bot --bot-home "$bot_home"

# 2. Prepare a Tactpin-managed local workspace
node "$cli" setup --project "$project" --agent "$agent" --id "$id" --mode new-bot

# 3. Use the coding tool directly
node "$cli" setup --project "$project" --agent "$agent" --id "$id" --mode agent-only
```

| Choice | Additional changes to review | What stays untouched |
|---|---|---|
| existing-bot | One file at `<bot-home>/skills/tactpin-<id>-<agent>/SKILL.md` and any required directories | Existing instructions, memory, other skills and schedules. No second bot home. |
| new-bot | Role files, interview and delegation procedures under `~/.tactpin/coordinator` and the project skill | Unrelated bots. The private workspace is shared by projects explicitly using this mode. |
| agent-only | None beyond the common runtime, private project data and coding-tool hook | All bot files, including those created for other projects. |

**Profile or local hook.** This is independent of the three choices. In profile mode the hook runs for the chosen profile and identifies registered checkouts, including linked worktrees. In an isolated Orca or Claude workspace, add `--local` to setup, doctor and disconnect. Local mode writes an ignored `.claude/settings.local.json` in the targeted checkout and may add a local Git exclusion. It binds the hook to the selected personal home. Enroll each worktree needing a local hook. Do not mix both hook scopes for the same agent. Codex uses profile mode.

**Optional rule.** Supply the exact one-line sentence as stdin with `--rule-stdin` on both preview and apply. Prefer the host's stdin API. Do not interpolate a rule into shell code or save it in shell history. Repeat setup without the rule to keep an existing map. Rules can reach the model provider and session logs.

**Optional fact policy.** Review is the default. Only choose `--auto-facts` with specific consent to trust exact lines from `docs/tactpin-facts.md` across all worktrees of the project. Use `--manual-facts` in another preview to turn automatic acceptance off.

## 4. Review and apply

Show the project, coding tool, connection registry, new private folders, onboarding choice, actual folder or “no bot”, exact files to create or refresh, affected agents and worktrees, runtime and map, settings command, optional local exclusion, fact policy and preference. Show preserved custom files if any. A bot skill contains local paths. Keep bot folders outside Git. If a path is ambiguous, stop before writing.

Connecting the host, adding a skill to an existing bot and saving a recurring rule are separate choices. Get approval for the actual scope. Do not repeat an already answered question. With approval, repeat the exact preview command and input, adding `--apply --confirm TOKEN` where TOKEN is the preview's confirm value. A changed mode, bot folder, settings or rule requires a new preview. Never reuse a token across targets. A token cannot authenticate a person.

Example for option 3 only:

```sh
node "$cli" setup --project "$project" --agent "$agent" --id "$id" --mode agent-only --apply --confirm TOKEN
```

## 5. Verify the coding tool and the bot separately

```sh
node "$cli" doctor --project "$project" --agent "$agent"
```

Add `--local` if chosen. Check the settings path and onboardingMode. In agent-only mode `bot` is null. For the two bot modes an installed skill is a file check. It does not mean that a bot session has loaded it. Report these distinct results.

The owner handles any workspace or hook trust prompts. Open a **new** coding session and ask it without tools for the project ID and revision from the Project preferences header. Never provide the expected values in that question. Compare its actual revision with `doctor --observed REVISION`, or check a startup receipt with `--session SESSION_ID`. Do not reuse an unknown or stale session. An unrelated checkout should receive nothing.

- **Existing bot** — open that same bot again. Ask it to read the exact `bot.skill` path from the receipt, run the context command in that skill, and return only the ID and revision. A host that automatically discovers skills can use the skill by name. Do not replace the bot's instructions.
- **New bot** — open `bot.directory` in a local agent host. Follow its AGENTS.md and use the skill for the enrolled checkout. Check the ID and revision as above. The owner chooses whether to connect any external accounts or schedules.
- **Connect only Claude Code or Codex CLI** — the fresh coding session is the last step. Do not ask for a bot name or folder.

For a first handoff see [the delegation example](docs/delegation.md). Report what the CLI checked and what was actually observed in the host. Include any backup path and how to remove the connection.

## Change or remove a connection

Use the original host profile and hook scope. Preview disconnect first. To change the bot choice, disconnect that checkout and agent first, including any other locally enrolled worktrees for that agent. Then set it up with the new choice. Other projects and personal preferences remain intact.

```sh
installed="$HOME/.local/share/tactpin/releases/0.3.0/cli.mjs"
node "$installed" disconnect --project "$project" --agent "$agent"
node "$installed" disconnect --project "$project" --agent "$agent" --apply
```

On final disconnection, an unchanged project skill is removed. Edited, missing or inaccessible skills are reported and never overwritten. The local bot workspace and private notes remain. Removing a link does not erase earlier conversations. Read [the recovery guide](docs/architecture.md#recovery-and-updates) before changing Node, moving a checkout or migrating a bot.
