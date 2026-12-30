# Tactpin 0.3 architecture

The host owns the conversation and tool permissions. Tactpin owns a small local registry, reviewed project context and verification records. It never contacts a provider, runs the task itself or grants execution authority.

## Storage and scope

| Location | Role |
|---|---|
| Reviewed Git release | Source, documentation and synthetic tests. It can be removed after installation. |
| `~/.local/share/tactpin/releases/0.3.0/` | Versioned Node modules used by the hooks and CLI. No network updater. |
| `~/.tactpin/projects.json` | Checkout and private agent profile bindings, base-map fingerprints and fact policy. |
| `~/.tactpin/areas/<id>.md` | Editable starting preference. External edits require a separate map review. |
| `~/.tactpin/inbox/<id>.json` | Canonical proposals, provenance, review state, task checks and outcomes for this project. |
| `judgment/`, `lessons/`, `loops/`, `evals/` in the private directory | Generated Markdown views of decisions, sourced observations, pending review items and results. No automatic import of handwritten files. |
| `~/.tactpin/receipts/` | Bounded diagnostics keyed by a digest of project, agent, profile and session ID. |
| `~/.tactpin/coordinator/` | Optional private workspace created only through new-bot setup. |
| `<chosen bot>/skills/tactpin-<id>-<agent>/SKILL.md` | A scoped link installed in either bot mode. Includes private paths and commands and no preference text. |

## Two separate choices

The onboarding choice belongs to each project and coding tool. Use `existing-bot` to install a project skill in an existing bot folder, `new-bot` to provision a local delegation workspace and link it, or `agent-only` to install just the agent connection. Editing the hook scope (`local` or `user`) does not select a bot. The CLI preview and doctor expose the former as `onboardingMode` and the setup preview keeps `mode` for hook scope.

Existing bot folders are selected by absolute path and must sit outside Git. Setup reads marker metadata and checks file ownership and directory identity. It never rewrites the existing bot's role, memory or unrelated skills. A conflicting skill blocks installation. For a new workspace, existing custom instructions are preserved. An unchanged 0.2 entry point can be recognized and refreshed during an approved new-bot upgrade.

The confirmation digest binds the file plan and chosen target. A cancelled wizard has no effect. Disconnect removes an unmodified link after the last matching registration is revoked. Missing, edited or replaced links are left for review. Other registrations are independent. A diagnostic result of `installed` means the managed skill is present and unchanged. Confirm separately that the intended bot host can read it. For new bot workspaces, doctor also reports missing or linked role files and procedures in `bot.missing` and returns exit 2 if any need attention. Preview new-bot again to restore missing files.

Startup resolves an **absolute** working directory to its Git root and common directory. The listed worktrees, filesystem identity of the common directory, local project ID, selected agent and profile must agree. There is no match by basename, remote URL or fallback working directory. A new checkout in a reused path does not inherit the old preference. Linked worktrees intentionally share context and the review ledger. Register only trusted worktrees. The identity check protects against accidental reuse, not malicious local code.

## Installation and host delivery

1. Preview shows the exact target, scope, executable, host settings, private files, policy and initial preference. Application compares a confirmation digest with the current inputs including previous settings. Existing notes are preserved. The CLI cannot tell who entered a confirmation value.
2. Setup stages runtime modules, provisions only the selected bot files, backs up changed host JSON and updates the registry under a local lock. A new registration becomes visible last. Newly added, unchanged bot files are rolled back if setup fails before the registry commit. There is no transaction spanning host settings and private files.
3. Claude Code's [SessionStart and SubagentStart](https://code.claude.com/docs/en/hooks) and Codex CLI's [SessionStart](https://learn.chatgpt.com/docs/hooks) call the same selector. Claude child injection is limited to general-purpose and claude subagents. Other child types are not enrolled. Unknown inputs are silent.
4. The renderer checks the approved base file, combines it with active facts and decisions, and includes a revision tied to the content, project, agent and profile. The entire context including its header must fit in 3,000 UTF-8 bytes. A missing, symlinked, example-marked, changed or oversized map is withheld. An initial map with no preference contains a project heading.
5. Real session starts with an ID can record a receipt containing a hashed key, revision, event type and time. A subagent never overwrites the parent's receipt. No prompts or session transcripts are collected. An unavailable receipt is unknown. Retention is bounded to 128 recent valid keys.

The default profile adapter updates `$CLAUDE_CONFIG_DIR/settings.json` or `$CODEX_HOME/hooks.json`, defaulting to `~/.claude` or `~/.codex`. The optional Claude `--local` mode writes `.claude/settings.local.json` in the selected worktree only. It sets HOME and CLAUDE_CONFIG_DIR for the hook subprocess. Local mode requires trusting all host sessions that open that worktree, as the command explicitly selects the installed profile. Do not use it for an untrusted or shared checkout. Local settings can contain absolute paths. Tracked files are rejected, a Git-local ignore entry is added if necessary, and existing local settings backups stay in the private home. Do not force-add them. Local mode needs an explicit hook in each worktree even though its data is shared. You may not mix both modes for Claude in the same private home.

The installer uses ordinary strict JSON, rejects duplicate keys and conflicting groups, and never adjusts trust settings. System settings, plugins and inline TOML may also affect delivery. Review them separately. A matching stable Homebrew Node symlink is preferred to avoid breaking hooks on routine upgrades.

## What doctor can establish

| Signal | Meaning |
|---|---|
| `configured` and `delivery` | The installed settings match the generated command. A local invocation delivered expected context, and a negative probe emitted nothing. |
| `unknown` | No usable evidence for this host session. Local success alone leaves this state unchanged. |
| `delivered` | A hook reported the current revision for the supplied session ID. It does not establish that the model followed it. |
| `current` | The supplied observation equals the current revision and does not conflict with the session receipt. |
| `stale` | Reported or recorded revision differs. Start a new worker before reusing a brief. |

Use a genuinely observed header, not the revision printed by the local CLI. Context changes do not rewrite a conversation that is already open, even an empty one. If supplying a session ID or observed revision to delegate, unknown or stale evidence blocks dispatch. A task stores its originating revision. Verification fails if that revision is no longer current. Doctor exits 2 for a stale result or unknown requested session. Missing integrations and invalid inputs fail separately.

## Review and delegation

The [delegation guide](delegation.md) describes the CLI contract. A shared lock protects enrollment and workflow changes. The project ledger is replaced atomically. Generated views are derived and never used as proof. The CLI checks the rendered result before publication and reads it back afterward. It accepts no caller-supplied context proof. A failed view refresh returns a warning. The ledger has an 8 MiB limit. Keep a private backup before manual archival.

A one-time decision is consumed by one brief and does not enter the recurring context. An open verification gap can become a decision or evidence-backed lesson. Automatic facts require opt-in and an exact sentence in the trusted project file. A change to an approved file on disk does not by itself alter any fact record. Submit a replacement or retire the prior entry.

Only the checks, outcome and failure labels are saved for a task. Actual worker answers and generated briefs are not saved. The project registry, rules, source labels and acceptance checks remain sensitive. A few explicit English and Korean standing permissions are rejected. The lint cannot understand every wording or authorize actions. Use the original system's access controls.

## Recovery and updates

- Review the settings path in the preview. If the profile is wrong, run from the correct environment. Do not copy credentials or force a trust decision. If a chat opened before installation or a rule change, open a new one.
- For a changed base map, restore the original or run `review-map`, inspect the new contents and pass the returned value with `--confirm` after approval. A changed profile, duplicate hook or edited command requires manual inspection. Never restore a whole backup over newer edits without review.
- For interrupted writes, examine `.setup-lock` inside the private home and any adjacent `.adapter.tmp` in the host settings directory. Check for live writers before moving stale artifacts aside. Never remove personal maps as a repair step.
- To upgrade 0.1 or 0.2, disconnect each registration using the original installed CLI, profile and hook scope before connecting the new release. Keep the previous runtime until you verify the replacement. Choose new-bot to reuse the managed workspace, or agent-only to leave it untouched. Review any preserved custom instructions for older version paths. Do not downgrade a reviewed ledger to a release that cannot read it.
- Run disconnect for each selected agent, and each local worktree when using local mode. Notes, backups and coordinator files remain. A missing checkout or a removed Node version may require manual removal of only the identified hook groups. Local excludes are retained to prevent accidental Git exposure.
- Test with `node --test test/*.test.mjs` and `node src/cli.mjs demo`. Test hosts with disposable profiles and synthetic preferences. Never upload private maps, credentials or host session logs.
