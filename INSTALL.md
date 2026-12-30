# Install Tactpin 0.5

Use Node.js 20+ on macOS, Linux or WSL. No package manager, network daemon or API key is needed for the core. Git 2.36+ is only required for Git project connections. The same guide works from a downloaded folder or the [Tactpin skill](SKILL.md) with its source files.

**For agents** — speak the owner's language and preserve their starting folder. If the request is just a link, ask whether they want to inspect or install. Do not install or scan for existing notes without a request. For an explicit request, go directly to the matching step. Never ask the owner to repeat a choice.

## Start from a reviewed copy

Save the original folder before downloading. Review the source and revision. Use an unpacked 0.5.0 ZIP or skill folder that includes src/. If starting from a URL, first confirm the exact release exists in the [tag list](https://github.com/sh5623/tactpin/tags). A public default branch may be older. Never silently fall back to a different version.

```sh
original="$(pwd -P)"
cli="/absolute/path/to/unpacked/tactpin/src/cli.mjs"
node "$cli" --help
```

Confirm that the first line reads `tactpin 0.5.0`. Stop on failure. For a previous version, see [enrollment and recovery](docs/enrollment.md). Reuse a reviewed copy of this version when available. Never select the engine or the user's notes folder as the target project. Upgrading users should [disconnect with the previous version first](docs/architecture.md#recovery-and-updates), including before manual setup.

- **Try one correction** — run `node "$cli" try --scope project --lang en`. Repeat with `once` or `reject` as needed. This compares simulated answers with actual checks in an automatically removed home. It does not call a model.
- **Make a personal work folder** — follow the next section. No Git or bot is required.
- **Connect my project** — skip to [project setup](#1-ask-what-the-owner-wants-to-connect). This also creates the work folder if needed.

A person at a terminal may use `node "$cli" onboard --interactive --lang ko` or `--lang en`. Enter at the final prompt cancels the plan. Noninteractive agents should use `onboard --lang ko` or `onboard --lang en` to read choices, then use explicit previews.

## Start without a Git project

```sh
node "$cli" init --id desk --lang en
```

Offer one optional recurring preference with `--rule-stdin`, sent as a single line to both preview and apply through private stdin. The ID defaults to `desk`. Choose a short lowercase ID and use `--title "Weekly report"` for the display name. Korean names are supported. Use `--folder "/absolute/path/My Vault/Tactpin"` on first setup to select a dedicated empty or new directory. The suggested default is `~/Tactpin`. If occupied, setup suggests a sibling such as `~/Tactpin Notes`. Always use the actual returned path. Do not point at an existing vault root. Keep notes outside Git, settings, plugin and bot directories. One personal home uses one notes location. Review any sync and sharing settings. Display the preview's `notes`, installed runtime, registry, preference and scope to the owner. Explain that agent prompts may leave their computer.

With the owner's approval repeat the preview with the same inputs, adding `--apply --confirm TOKEN`. Replace TOKEN only with the displayed preview's value. For the default folder, use these commands.

```sh
node "$cli" init --id desk --lang en --apply --confirm TOKEN
installed="$HOME/.local/share/tactpin/releases/0.5.0/cli.mjs"
node "$installed" context --space desk
```

Point the owner to `notes.start`. Show the accepted text. Offer a [first handoff](docs/delegation.md#one-correction-without-git) using the current agent. No hook or bot is installed for a standalone space. `--agent claude` (default) or `--agent codex` selects the recipient of its brief. For an automatic hook later, preview project setup with the same ID. Attaching preserves the note and review ledger. Use `--project` and `--agent` for that ID after attachment. Pending tasks may become stale when the profile changes.

## Transfer an existing knowledge folder

[Migration](docs/migration.md) covers explicit import into the selected notes folder, multiple areas sharing one map, scoped delivery, a separate opt-in bot link with or without Git, and restoration. [한국어 가이드](docs/migration.ko.md)

## Review a long note

Edit the Markdown file in `areas/`. `inbox/Notes.md` is a personal scratchpad. Tactpin never reads it as an instruction. Opening the folder in a text editor, Obsidian or Orca requires no special plugin. Open `Start.md` and follow relative links. The review page and Start.md are generated. Modified generated pages are preserved with a warning.

```sh
node "$installed" status --space desk
node "$installed" review-map --space desk --lines 1-3,8
node "$installed" review-map --space desk --lines 1-3,8 --confirm TOKEN
node "$installed" refresh --space desk
```

The example assumes a note with at least eight lines. Use existing one-based lines, in order. Omit `--lines` to review the whole file. Show the previous snapshot, selected lines, outgoing content, byte budget and recipients before confirming. Never choose a subset silently. Editing the draft leaves the approved version active. An edit anywhere in the full draft after preview invalidates its confirmation. Check current notes with `status`, or regenerate the human-readable pages with `refresh`. Check the exact current delivery with `context`. Full Markdown notes can be up to 512 KiB. The approved header, excerpt and active rules together must fit within 3,000 UTF-8 bytes.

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

Use the original owner-selected checkout. If there is no Git project, offer a standalone space or ask for an explicit checkout. Never enroll an engine or bot home. Choose the owner's profile, one per agent. Local IDs are 1–48 lowercase letters, digits or hyphens, starting with a letter or digit.

```sh
project="$(git -C "$original" rev-parse --show-toplevel)"
```

Stop if this fails. A terminal user may run `node "$cli" onboard --project "$project" --lang en` to start the project wizard. Add `--folder` for a custom first-use destination, `--delivery manual` to leave an existing context provider in charge or `--local` for a Claude checkout hook.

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

**One startup provider.** Automatic delivery checks recognizable context providers before setup and at startup. If another provider owns the map, use `--delivery manual` and omit `--local`. Explain the trade-off, then review a new preview. Manual mode leaves profile settings and checkout hooks untouched and uses explicit `context` or `delegate` calls. See [routing](docs/routing.md) for detection limits and recovery. Never disable a plugin silently.

**Profile or local hook.** This is independent of the three choices. In profile mode the hook runs for the chosen profile and identifies registered checkouts, including linked worktrees. In an isolated Orca or Claude workspace, add `--local` to setup, doctor and disconnect. Local mode writes an ignored `.claude/settings.local.json` in the targeted checkout and may add a local Git exclusion. It binds the hook to the selected personal home. Enroll each worktree needing a local hook. Do not mix both hook scopes for the same agent. Codex uses profile mode.

**Optional rule.** Supply the exact one-line sentence as stdin with `--rule-stdin` on both preview and apply. Prefer the host's stdin API. Do not interpolate a rule into shell code or save it in shell history. Repeat setup without the rule to keep an existing map. Rules can reach the model provider and session logs.

**Optional fact policy.** Review is the default. Only choose `--auto-facts` with specific consent to trust exact lines from `docs/tactpin-facts.md` across all worktrees of the project. Use `--manual-facts` in another preview to turn automatic acceptance off.

## 4. Review and apply

Show the visible notes directory, any copied private text, the project, coding tool, connection registry, new private folders, onboarding choice, actual folder or “no bot”, exact files to create or refresh, affected agents and worktrees, runtime and map, settings command, optional local exclusion, fact policy and preference. Show preserved custom files if any. A bot skill contains local paths. Keep bot folders outside Git. If a path is ambiguous, stop before writing.

Connecting the host, adding a skill to an existing bot and saving a recurring rule are separate choices. Get approval for the actual scope. Do not repeat an already answered question. With approval, repeat the exact preview command and input, adding `--apply --confirm TOKEN` where TOKEN is the preview's confirm value. A changed mode, bot folder, settings or rule requires a new preview. Never reuse a token across targets. A token cannot authenticate a person.

For option 3 with the default profile, the command is

```sh
node "$cli" setup --project "$project" --agent "$agent" --id "$id" --mode agent-only --apply --confirm TOKEN
```

## 5. Verify the coding tool and the bot separately

```sh
node "$cli" doctor --project "$project" --agent "$agent"
```

Add `--local` if chosen. Check the settings path and onboardingMode. In agent-only mode `bot` is null. For the two bot modes an installed skill is a file check. It does not mean that a bot session has loaded it. Report these distinct results.

Manual delivery requires no hook check. Use `doctor` for the connection and `context` for the text. Start a fresh authorized worker explicitly. A manual connection has no startup receipt.

For automatic delivery, the owner handles any workspace or hook trust prompts. Open a **new** coding session and ask it without tools for the project ID and revision from the Project preferences header. Never provide the expected values in that question. Compare its actual revision with `doctor --observed REVISION`, or check a startup receipt with `--session SESSION_ID`. Do not reuse an unknown or stale session. An unrelated checkout should receive nothing.

- **Existing bot** — open that same bot again. Ask it to read the exact `bot.skill` path from the receipt, run the context command in that skill, and return only the ID and revision. A host that automatically discovers skills can use the skill by name. Do not replace the bot's instructions.
- **New bot** — open `bot.directory` in a local agent host. Follow its AGENTS.md and use the skill for the enrolled checkout. Check the ID and revision as above. The owner chooses whether to connect any external accounts or schedules.
- **Connect only Claude Code or Codex CLI** — the fresh coding session is the last step. Do not ask for a bot name or folder.

**Optional interviews.** For existing bots with an established queue, offer the [interview connector](docs/interviews.md). Review the exact bot script, future question scope, sync schedule and proposed exports separately. Never change an existing timer or send a message without permission. An answer alone cannot approve a new rule.

For a first handoff see [the delegation example](docs/delegation.md). Report what the CLI checked and what was actually observed in the host. Include any backup path and how to remove the connection.

## Change or remove a connection

Use the original host profile and hook scope. Preview disconnect first. To change the bot choice, disconnect that checkout and agent first, including any other locally enrolled worktrees for that agent. Then set it up with the new choice. Other projects and personal preferences remain intact. [Connection recovery](docs/enrollment.md) explains safe changes to linked worktrees.

```sh
installed="$HOME/.local/share/tactpin/releases/0.5.0/cli.mjs"
node "$installed" disconnect --project "$project" --agent "$agent"
node "$installed" disconnect --project "$project" --agent "$agent" --apply
```

Stop sync first. Restore any explicit bot path changes and review the queue. On final disconnection, the ID goes back to standalone mode and an unchanged project skill is removed. Edited, missing or inaccessible skills are reported and never overwritten. The local bot workspace and private notes remain. Removing a link does not erase earlier conversations. Read [the recovery guide](docs/architecture.md#recovery-and-updates) before changing Node, moving a checkout or migrating a bot.
