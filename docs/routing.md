# Use one source of startup context

An agent can read several settings files at startup. If two hooks send project instructions, the model may see both. Tactpin checks likely conflicts before automatic setup and again on each supported hook event. It never runs a discovered command to test what it might do.

## Pick a delivery mode

| Mode | Behavior |
|---|---|
| `--delivery auto` (default) | Installs Tactpin hooks in the selected profile, or in the selected Claude checkout with `--local`. A detected conflict stops setup. A later conflict silences Tactpin on startup. |
| `--delivery manual` | Leaves the host settings and Git exclusions alone. Use `context` to read the approved text and `delegate` to prepare a brief explicitly. Any shared Tactpin profile hook for another project stays silent for this registration. |

This choice is separate from using an existing bot, creating a bot workspace or working directly with a coding agent. Manual delivery can keep your existing plugin responsible for startup context. Inspect the content of any brief before handing it to the worker. A Tactpin revision covers only Tactpin's contribution. It cannot describe what a different plugin delivered.

### Keep an existing plugin

Preview in a trusted checkout, using the appropriate agent, ID and source path. Review the plan before applying it according to the [installation guide](../INSTALL.md).

```sh
node "$cli" setup --mode agent-only --delivery manual --project "$project" --id shop --agent claude
```

Leave out `--local` in manual mode. After applying the plan, read the context directly.

```sh
node "$cli" context --project "$project" --agent claude
```

### Change the delivery owner

Older Tactpin releases can read the same registry without recognizing manual mode. Disconnect all older Tactpin hooks before upgrading, including upgrades to manual delivery. A detected old or altered Tactpin command blocks both modes. Inspect the registered command before removing it.

To move an active Tactpin connection to a different delivery mode, disconnect the original enrollment first. Use its original CLI, profile and hook scope, including each enrolled local worktree. To choose Tactpin for automatic delivery, remove the overlapping startup behavior using the previous tool's controls, then preview again. Tactpin does not disable plugins or edit their configuration. An owner may prefer to keep manual delivery when an existing plugin also serves other projects.

## Recover from a Node upgrade

In 0.5, generated hooks and interview scheduler commands resolve Node when they run. Use a trusted PATH containing Node.js 20+ and Git 2.36+ in your terminal, agent host and scheduler. The launcher skips relative entries, package binaries under `node_modules` and directories inside Git project checkouts. It recognizes the conventional `~/.nvm` and `~/.asdf` installation roots and checks the standard system locations `/opt/homebrew/bin`, `/usr/local/bin` and `/usr/bin`. A missing engine or unavailable Node will silence a startup hook. Run `doctor` from the intended environment and check a fresh session. A scheduler needs a working PATH of its own.

If a 0.4 hook still names a removed Node executable, the new CLI can remove a recognized old registration without running the old command. Use the original project path, profile and hook scope. Stop old watch processes and scheduled jobs before doing this. For example, to preview removal of an old project-local Claude connection, run the following from a reviewed 0.5 checkout.

```sh
node src/cli.mjs disconnect --project "$project" --agent claude --local
```

Review the hook, bot skill and settings path. Add `--apply` only if the plan is correct. Omit `--local` for profile installations. The CLI requires matching event groups and the exact historical template for that home, coding tool and CLI. It refuses changed commands and duplicate groups. Keep the previous runtime until all its connections have been removed. Enroll again with 0.5, then regenerate any interview schedule commands from the new receipt. Legacy scheduler text already installed by the owner cannot update itself.

수동 연결에서는 시작 훅과 수신 기록이 없으므로 `context`로 승인한 기준을 확인하고 새 작업자에게 명시적으로 전달하세요. Node 경로가 바뀌어 0.4의 훅을 해제할 수 없다면 기존 계정과 설정 범위를 유지하고 0.5의 해제 미리보기를 사용하세요. 직접 수정한 명령은 자동 제거하지 않습니다. 이전 예약 명령도 새 동기화 안내에 맞게 교체해야 합니다.

## What the check can see

- **Claude Code** — the selected profile's settings, the project’s `.claude/settings.json` and `.claude/settings.local.json`, enabled plugin names, and applicable plugin installations listed in the profile's `plugins/installed_plugins.json`. For indexed installations under the profile's plugins folder, it checks standard hook files and inline or local JSON references in the plugin manifest. A local hook also checks the calling profile before using the installed owner's context.
- **Codex CLI** — the selected profile and project `.codex` hook files plus recognizable inline startup declarations in their `config.toml` files.
- **Likely collisions** — recognizable project context or memory providers, map loading commands, commands emitting additional context, and duplicate or older Tactpin hook commands. Warnings name the source category. Commands, account details and hook bodies are excluded from the warning.

Missing settings files are ordinary on a clean install. Invalid hook JSON, linked settings paths, unsafe plugin paths or an oversized settings file can stop automatic delivery. Use the manual mode while reviewing the configuration. Tactpin never searches all profiles or reads unrelated plugin directories.

Detection is conservative and uses static indicators. A generic launcher can hide custom logic. An enabled plugin may conditionally emit nothing for a particular repository. Host policy, unindexed plugins, dynamically supplied settings and complex inline TOML need separate review. If a competing injector is possible, select manual delivery and verify a fresh session before trusting automatic startup. A successful local diagnostic cannot establish what a live host or a different profile actually loaded.
