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

Older Tactpin releases can read the same registry without recognizing manual mode. Disconnect any older Tactpin hooks before upgrading, including upgrades to manual delivery. A detected old or altered Tactpin command blocks both modes. Inspect the registered command before removing it.

To move an active Tactpin connection to a different delivery mode, disconnect the original enrollment first. Use its original CLI, profile and hook scope, including each enrolled local worktree. To choose Tactpin for automatic delivery, remove the overlapping startup behavior using the previous tool's controls, then preview again. Tactpin does not disable plugins or edit their configuration. An owner may prefer to keep manual delivery when an existing plugin also serves other projects.

## What the check can see

- **Claude Code** — the selected profile's settings, the project’s `.claude/settings.json` and `.claude/settings.local.json`, enabled plugin names, and applicable plugin installations listed in the profile's `plugins/installed_plugins.json`. For indexed installations under the profile's plugins folder, it checks standard hook files and inline or local JSON references in the plugin manifest. A local hook also checks the calling profile before using the installed owner's context.
- **Codex CLI** — the selected profile and project `.codex` hook files plus recognizable inline startup declarations in their `config.toml` files.
- **Likely collisions** — recognizable project context or memory providers, map loading commands, commands emitting additional context, and duplicate or older Tactpin hook commands. Warnings name the source category. Commands, account details and hook bodies are excluded from the warning.

Missing settings files are ordinary on a clean install. Invalid hook JSON, linked settings paths, unsafe plugin paths or an oversized settings file can stop automatic delivery. Use the manual mode while reviewing the configuration. Tactpin never searches all profiles or reads unrelated plugin directories.

Detection is conservative and uses static indicators. A generic launcher can hide custom logic. An enabled plugin may conditionally emit nothing for a particular repository. Host policy, unindexed plugins, dynamically supplied settings and complex inline TOML need separate review. If a competing injector is possible, select manual delivery and verify a fresh session before trusting automatic startup. A successful local diagnostic cannot establish what a live host or a different profile actually loaded.
