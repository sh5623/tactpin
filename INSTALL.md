# Install Tactpin with a coding agent

Use this guide for v0.2.0 in a local Claude Code or Codex CLI session on macOS, Linux or WSL. Requires Git 2.35+ and Node.js 20+. There are no package dependencies, services or remote accounts to configure for Tactpin itself.

## 1. Confirm the target

If the user only shared a link, ask whether they want to connect this checkout. If installation is already requested, continue. Capture the working directory **before** downloading anything. Ask for an existing checkout if it is not a Git project. Never guess a neighboring repository, scan other accounts, copy credentials or import a prior knowledge store.

Choose the current local agent and profile. One profile per agent is supported. Ask the user for a short local ID or suggest one. Use 1–48 lowercase letters, digits or hyphens starting with a letter or digit. Register identical folder names independently. Only trusted checkouts and worktrees should be enrolled. Do not disable any approval gates or make trust decisions on the owner's behalf.

## 2. Review the release

```sh
original="$(pwd -P)"
project="$(git -C "$original" rev-parse --show-toplevel)"
tmp="$(mktemp -d)"
git clone --depth 1 --branch v0.2.0 --single-branch https://github.com/sh5623/tactpin.git "$tmp/engine"
git -C "$tmp/engine" rev-parse HEAD
cli="$tmp/engine/src/cli.mjs"
```

Stop on any failure. Check the owner, release, revision and code under `src/`. A tag alone is not a signature. Reuse an already reviewed, clean checkout of this release if available. If another release is installed, follow [the upgrade steps](docs/architecture.md#recovery-and-updates). Do not mix versions.

## 3. Ask one short onboarding question

Speak in the owner's language. Ask only for missing information.

> Shall I connect this project to Claude Code? What's one recurring preference you want in every handoff? You can skip this or say “just this time.”

Keep task-only answers out of setup. Do not persist permission to push, merge, deploy, delete or skip checks. Keep sensitive data and customer identifiers out of rules. Automated approval modes can act on model mistakes. Keep consequential actions behind independent controls.

The default hook lives in the user's profile and reaches the registered checkout and linked worktrees. For **an isolated Orca or Claude profile** use `--local` on setup, doctor and disconnect. It adds only a project-local Claude settings group, binds the hook to the selected private home and profile, and may add a local Git exclude. It never enables trust. This mode requires a separate installation in each worktree where automatic startup delivery is needed. Do not combine local and user modes for Claude in the same Tactpin home. Codex uses user mode.

## 4. Show the exact preview, then apply

Run from the original project. Use absolute paths. Example with **no initial rule**:

```sh
agent=claude
id=shop
node "$cli" setup --project "$project" --id "$id" --agent "$agent"
```

For a recurring rule, pass `--rule-stdin` and the exact one-line sentence on stdin during **both** preview and application. Use the host's stdin API or a terminal prompt. Never interpolate free text into shell commands or put private rules in command history.

```sh
IFS= read -r preference
printf '%s\n' "$preference" | node "$cli" setup --project "$project" --id "$id" --agent "$agent" --rule-stdin
```

Show the project, all affected worktrees, agent, private map, runtime, coordinator folder, settings file, exact command, fact policy, optional exclude change and proposed text. Explain that the provider can receive the map and may log it. The default policy requires review for facts. Use `--auto-facts` only with explicit owner consent to trust exact lines from `docs/tactpin-facts.md` across this project's worktrees. To revoke that option use `--manual-facts` in a new preview.

Connection and recurring storage are separate choices. Get confirmation for the actual changes. If the owner already specified both, do not require another round of answers for the same scope. Pass the preview's `confirm` value as `TOKEN` only after approval. Repeat flags exactly. The token is a change identifier, not proof of identity.

```sh
# No rule or existing map
node "$cli" setup --project "$project" --id "$id" --agent "$agent" --apply --confirm TOKEN

# Alternative for a new rule
printf '%s\n' "$preference" | node "$cli" setup --project "$project" --id "$id" --agent "$agent" --rule-stdin --apply --confirm TOKEN
unset preference
```

For local Claude mode, include `--local` in both commands. An existing map cannot be overwritten via setup. Use `inbox` and `review` for corrections. If the owner chooses to edit the base Markdown directly, the hook will withhold the changed map until `review-map` and then `review-map --confirm TOKEN` with the same project and agent. Show any proposed changes and their scope first.

## 5. Verify the actual host

```sh
node "$cli" doctor --project "$project" --agent "$agent"
```

Report separately whether settings were changed, the locally executed command passed, and a new host session actually saw the current revision. Inspect the exact profile path. Review workspace trust in Claude Code or `/hooks` in Codex. People handle trust prompts. Do not claim host delivery based on local doctor alone.

Open a **new** session after enrollment. Even an unused chat might have loaded an earlier revision. Ask it, without file or tool access, for only the project ID and revision in its Project preferences header. Do not give it the expected values. Substitute its answer below.

```sh
node "$cli" doctor --project "$project" --agent "$agent" --observed REVISION
```

If available, `--session SESSION_ID` checks the last startup receipt for that exact session. A receipt only shows that the hook emitted a map. If the host has no header or reports a stale revision, check profile and trust first. Do not reuse the worker. An unrelated checkout must receive no context. Tell the owner where the editable map and any settings backup live.

## 6. Use the coordinator

Open the installed `~/.tactpin/coordinator` as the working folder of a separate local agent, or give an existing coordinator its AGENTS.md. Do not overwrite an existing bot profile. The installed folder includes a role, worker instructions and an interview procedure. Pair each task with an explicit target checkout and receiving agent. Follow [the complete example](docs/delegation.md) for a first handoff. The CLI prepares the prompt and checks the result. Your chosen agent host runs the worker.

## Disconnect

```sh
installed="$HOME/.local/share/tactpin/releases/0.2.0/cli.mjs"
node "$installed" disconnect --project "$project" --agent "$agent"
node "$installed" disconnect --project "$project" --agent "$agent" --apply
```

Add `--local` for a local installation. Disconnect removes the managed hook when it is no longer shared. It keeps your notes, existing backups and runtime. Empty settings objects and local exclude entries can remain. Existing conversations and provider logs may still hold earlier context.
