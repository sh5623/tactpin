# Tactpin 0.9.0 architecture

The package starts at [src/tactpin.mjs](../src/tactpin.mjs). A skill and a stdio MCP interface share the same local command handler. Each worker request is scoped to one work. The owner can inspect multiple works and approve shared bindings. Tools handle execution and transport. The core makes no provider calls.

| Module | Responsibility |
| --- | --- |
| engine | Route work, validate grants, preview owner actions, claim notifications, observe trusted metrics |
| brief, live | [Task navigation](brief.md), mandatory conditions, [scoped Markdown sections](live.md) and current decision inputs |
| dispatch, reader | [Shared launcher](routing8.md), checkout checks, [missing-guidance notices](routing8.md#when-guidance-is-missing) and a [read-only terminal lookup](brief.md#use-it-from-an-agent) |
| vault, recovery | Install an explicit list of modules, bind the device and [recover interrupted writes](recovery.md) under a single local writer lock |
| pages | Generate Start, decisions and checks without overwriting changed views. Keep editable work notes by work_id |
| coverage | Owner-reviewed placement, cross-references, per-warning evidence, held ranges and change detection. Schema 10 prevents older clients from interpreting reviewed pages without their restrictions. |
| transfer, library | Scan Markdown, retain source digests, present review issues, publish passages, compare and restore |
| connectors, hook-routes, routing | Scoped skill or direct file, registered project-to-work routing, verified Git worktrees, explicit shared plugin stores and reversible removal |
| documents, retirement | Maintain [editable originals](documents.md) and scoped selections shared across recipients. Withhold retired or ambiguous sections. |
| inbox | Private captures and manual Markdown notes, weekly diagnostics, owner triage and explicit proposals |
| operations | [Workspace checks](operations.md), local usage counters and isolated judgment cases |
| upgrade | Copy registered notes and sources from 0.6, 0.7 or 0.8 to a new English layout and reconnect on the device |
| queue | Approved existing-bot script for explicit question mirroring and untrusted replies. No automatic closing or external delivery |
| loop | Group proposals, scope decisions, bind handoffs, evaluate output, revisit affected drafts, compute health |
| stdio | MCP initialization and connection-scoped tools, no owner actions |

The folder contains editable work notes, optional sources, generated pages and a private portable ledger in `.tactpin/state.json`. It records decisions and previous revisions, proposals, exceptions, task checks and feedback. Worker output retention is opt-in per task. Protect all copies as personal data. The ledger is limited to 128 MiB. The hidden device directory `~/.local/share/tactpin/personal/` contains the registered location, expected ledger digest, connector details and trusted observation sources. A restored folder requires new connections. The installed code lives under `~/.local/share/tactpin/releases/0.9.0/`.

The local writer lock records its owner. The next read or write can reclaim a known dead writer and complete a published commit. Each capture binds its memo page, ledger and device registration in one private journal. For other operations this journal covers the ledger and registration. Recovery never replays external actions. Check connector changes and other files separately after a hard stop. Read [interrupted saves](recovery.md) for conflict handling and limits. Programs acting as the owner can access local data directly. The engine does not merge changes across devices.

Use the original installed CLI for recovery of earlier installations. Preview an [upgrade](../INSTALL.md#upgrade-from-06-07-or-08) from 0.6, 0.7 or 0.8 into a separate directory. Restore removes device grants. Verify the new folder before switching any host.

## Working copies and approvals

Managed directory names stay in English regardless of interface language. `Work/` holds the owner's work notes and approved live blocks. `Inbox/` receives private observations. `Records/` includes generated review and check pages. `Sources/` preserves the original relative paths and immutable source editions. Keeping old editions requires additional disk space.

An imported archive can remain a snapshot or be adopted for editing inside Tactpin. In snapshot mode, an explicit update can retain a unique verbatim selection when only surrounding text moved. New material remains private. Changes to reviewed evidence and holds require review. An ambiguous match suspends the affected selection. A retained selection preserves the same delivery revision until its text or scope changes.

After adoption, `Shared/` holds a single editable document for each eligible page. Approved sections point to their recipients and decisions. The engine projects the current text for each read without writing drafts into approved history. A change to a rule under the default review policy pauses that decision until the owner reviews it. Trusted mode permits automatic rule edits within the selected scope. Treat every program that can write those files as a trusted editor in that mode. Source archives remain intact. User edits cannot enroll a new recipient through Markdown alone.

Use [weekly review](inbox.md) and [workspace checks](operations.md) on demand. The engine does not need a background watcher on the previous source folder. A recorded hook output, an explicit acknowledgement and a verified answer are separate observations.

## Delivery and fallback

A hook routes each project to exactly one work. Only a registered common Git directory and a verified backlink qualify a linked checkout. The host profile and declared plugin roots are local device data. The default skill requires explicit invocation on hosts that honor that flag. Direct connections use a private guide outside skill discovery.

If a registered checkout can be identified but its guidance cannot be delivered, the running hook returns a stop notice with a limited reason. Unrelated checkouts remain silent. A host that never runs its hook cannot receive this notice. Check the actual route with `probe` and confirm delivery in a fresh session after changes to host settings.

A supported terminal can use the read-only command printed in the startup brief without configuring MCP. It checks the current profile, checkout and work revision each time. The short tag alone conveys no authority. A shell without the correct profile or an agent with no authorized local execution interface must ask for a current brief.

# Tactpin 0.5 architecture

The host owns the conversation and tool permissions. Tactpin owns a small local registry, reviewed project context and verification records. The core never contacts a model provider. An owner-approved interview connection runs one trusted local queue CLI.

## Storage and scope

| Location | Role |
|---|---|
| Reviewed Git release | Source, documentation and synthetic tests. It can be removed after installation. |
| `~/.local/share/tactpin/releases/0.5.0/` | Versioned Node modules used by the hooks and CLI. No network updater. |
| `~/Tactpin/Start.md` | Work index with links to editable notes, a scratchpad and review pages. The owner can choose another dedicated directory. |
| `~/Tactpin/areas/<id>.md` | Editable full source note, up to 512 KiB. |
| `~/Tactpin/inbox/Notes.md` | Owner's scratchpad, excluded from context. |
| `~/Tactpin/review/<id>.md` | Approved text, review history and readable checks. Private lines may be redacted. |
| `judgment/`, `lessons/`, `loops/`, `evals/` under `review/` | Linked pages by work ID. Decisions, facts, pending interviews and check outcomes. Underlying data stays in the private ledger. |
| `~/Tactpin/.tactpin-notes.json` | Folder format, project list and fingerprints of generated files. |
| `~/.tactpin/projects.json` | Space and checkout bindings, delivery mode, profile, notes location, approval fingerprints, interview configuration and fact policy. |
| `~/.tactpin/areas/<id>.md` | Private approved snapshot. Do not edit it directly. Tampering with the snapshot blocks the hook. |
| `~/.tactpin/inbox/<id>.json` | Canonical proposals, provenance, review state, task checks and outcomes for this project. |
| `judgment/`, `lessons/`, `loops/`, `evals/` in the private directory | Generated Markdown views of decisions, sourced observations, pending review items and results. No automatic import of handwritten files. |
| `~/.tactpin/receipts/` | Bounded diagnostics keyed by a digest of project, agent, profile and session ID. |
| `~/.tactpin/coordinator/` | Optional private workspace created only through new-bot setup. |
| `<chosen bot>/skills/tactpin-<id>-<agent>/SKILL.md` | A scoped link installed in either bot mode. Includes private paths and commands and no preference text. |

## Connection and knowledge ownership

The [migration procedure](migration.md) imports reviewed Markdown to `knowledge/` and retains a private manifest. The original directory is never read at startup. A map change is only a draft until explicitly reviewed. A [connection](enrollment.md) uses a registration generation and the checkout directory identity to invalidate old links and delivery records. New registrations upgrade the shared registry to v2. The original 0.4 CLI will reject it.

## Work without a repository

`init` prepares a dedicated folder and a named space. `context --space desk` can supply a brief without Git or a host hook. There is no background scanner. The first Git setup using this ID converts the space to a checkout binding and keeps its approved knowledge and task records. Other clones cannot claim this binding. Each new project needs explicit registration.

When a user edits the visible note, the last approved snapshot remains active. `status` reports pending drafts and `refresh` rebuilds the dashboard. Tactpin checks the full note digest, exact selected text, scoped recipients and current ledger when confirming a review. The published text retains selected lines in order. Headers and live corrections count toward the byte budget. There is no silent truncation. A generated file changed by the owner is preserved. Resolve conflicts before expecting a refreshed view.

## Separate choices

The onboarding choice belongs to each project and coding tool. Use `existing-bot` to install a project skill in an existing bot folder, `new-bot` to provision a local delegation workspace and link it, or `agent-only` to install just the agent connection. The delivery choice can be manual or automatic. Automatic hooks can be scoped to a Claude checkout or a user profile. See [one startup provider](routing.md). The CLI preview and doctor expose the former as `onboardingMode` and the setup preview keeps `mode` for hook scope.

Existing bot folders are selected by absolute path and must sit outside Git. Setup reads marker metadata and checks file ownership and directory identity. It never rewrites the existing bot's role, memory or unrelated skills. A conflicting skill blocks installation. For a new workspace, existing custom instructions are preserved. An unchanged 0.2, 0.3 or 0.4 entry point can be recognized and refreshed during an approved new-bot upgrade.

The confirmation digest binds the file plan and chosen target. A cancelled wizard has no effect. Disconnect removes an unmodified link after the last matching registration is revoked. Missing, edited or replaced links are left for review. Other registrations are independent. A diagnostic result of `installed` means the managed skill is present and unchanged. Confirm separately that the intended bot host can read it. For new bot workspaces, doctor also reports missing or linked role files and procedures in `bot.missing` and returns exit 2 if any need attention. Preview new-bot again to restore missing files.

Startup resolves an **absolute** working directory to its Git root and common directory. The listed worktrees, filesystem identity of the common directory, local project ID, selected agent and profile must agree. There is no match by basename, remote URL or fallback working directory. A new checkout in a reused path does not inherit the old preference. Linked worktrees intentionally share context and the review ledger. Register only trusted worktrees. The identity check protects against accidental reuse, not malicious local code.

## Installation and host delivery

1. Preview shows the exact target, scope, executable, host settings, private files, policy and initial preference. Application compares a confirmation digest with the current inputs including previous settings. Existing notes are preserved. The CLI cannot tell who entered a confirmation value.
2. Setup stages runtime modules, provisions only the selected bot files, backs up changed host JSON and updates the registry under a local lock. A new registration becomes visible last. Newly added, unchanged bot files are rolled back if setup fails before the registry commit. There is no transaction spanning host settings and private files.
3. Claude Code's [SessionStart and SubagentStart](https://code.claude.com/docs/en/hooks) and Codex CLI's [SessionStart](https://learn.chatgpt.com/docs/hooks) call the same selector. Claude child injection is limited to general-purpose and claude subagents. Other child types are not enrolled. Unknown inputs are silent.
4. The renderer checks the approved base file, combines it with active facts and decisions, and includes a revision tied to the content, active checks, project, agent, profile and enrollment. The entire context including its header must fit in 3,000 UTF-8 bytes. A missing, symlinked, example-marked, changed or oversized private snapshot is withheld. A detected injection conflict also silences the hook. An initial map with no preference contains a project heading.
5. Real session starts with an ID can record a receipt containing a hashed key, revision, event type and time. A subagent never overwrites the parent's receipt. No prompts or session transcripts are collected. An unavailable receipt is unknown. Retention is bounded to 128 recent valid keys.

Manual mode never edits host settings or local exclusions. In automatic mode the default profile adapter updates `$CLAUDE_CONFIG_DIR/settings.json` or `$CODEX_HOME/hooks.json`, defaulting to `~/.claude` or `~/.codex`. The optional Claude `--local` mode writes `.claude/settings.local.json` in the selected worktree only. It sets HOME and CLAUDE_CONFIG_DIR for the hook subprocess. Local mode requires trusting all host sessions that open that worktree, as the command explicitly selects the installed profile. Do not use it for an untrusted or shared checkout. Local settings can contain absolute paths. Tracked files are rejected, a Git-local ignore entry is added if necessary, and existing local settings backups stay in the private home. Do not force-add them. Local mode needs an explicit hook in each worktree even though its data is shared. You may not mix both modes for Claude in the same private home.

The installer uses ordinary strict JSON, rejects duplicate keys and conflicting groups, and never adjusts trust settings. System settings, plugins and inline TOML may also affect delivery. Review them separately. Generated commands resolve Node through a trusted absolute PATH and standard locations. The same selection applies to scheduled queue calls. See [runtime routing](routing.md).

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

The [delegation guide](delegation.md) describes the CLI contract. Named workflows add preferences only when explicitly requested and scope their checks to that task type. A reviewed decision can include literal checks. Active checks and any extra task-specific checks must all pass. Replacing a check changes the revision even when the instruction text stays the same. A single-use decision replaces the recurring checks for the same topic on its one handoff. Checks remain private. [Interview sync](interviews.md) can relay proposals and gaps to one approved bot queue. Replies stay separate from approved instructions. The optional foreground watcher stops on revocation or an invalidated connection. A shared lock protects enrollment and workflow changes. The project ledger is replaced atomically. Generated views are derived and never used as proof. The CLI checks the rendered result before publication and reads it back afterward. It accepts no caller-supplied context proof. A failed view refresh returns a warning. The ledger has an 8 MiB limit. Keep a private backup before manual archival.

A one-time decision is consumed by one brief and does not enter the recurring context. An open verification gap can become a decision or evidence-backed lesson. Automatic facts require opt-in and an exact sentence in the trusted project file. A change to an approved file on disk does not by itself alter any fact record. Submit a replacement or retire the prior entry.

Only the checks, outcome and failure labels are saved for a task. Actual worker answers and generated briefs are not saved. The project registry, rules, source labels and acceptance checks remain sensitive. A few explicit English and Korean standing permissions are rejected. The lint cannot understand every wording or authorize actions. Use the original system's access controls.

## Recovery and updates

For 0.4 or a moved checkout use [the detailed recovery guide](enrollment.md). The final checkout disconnect restores the same work ID for use with `--space`. A missing original checkout requires `init --recover --id ID` and separate confirmation.

- Review the settings path in the preview. If the profile is wrong, run from the correct environment. Do not copy credentials or force a trust decision. If a chat opened before installation or a rule change, open a new one.
- For a changed base map, restore the original or run `review-map`, inspect the new contents and pass the returned value with `--confirm` after approval. A changed profile, duplicate hook or edited command requires manual inspection. Never restore a whole backup over newer edits without review.
- For interrupted writes, examine `.setup-lock` inside the private home and any adjacent `.adapter.tmp` in the host settings directory. Check for live writers before moving stale artifacts aside. Never remove personal maps as a repair step.
- To upgrade 0.1, 0.2 or 0.3, disconnect each registration using the original installed CLI, profile and hook scope before connecting the new release. Keep the previous runtime until you verify the replacement. Do not initialize a 0.4 home while an earlier Tactpin hook is active. Only re-enroll a project after checking the visible copy of the private map and the notes destination. This upgrade does not import external knowledge folders. Choose new-bot to reuse the managed workspace, or agent-only to leave it untouched. Review any preserved custom instructions for older version paths. Do not downgrade a reviewed ledger to a release that cannot read it.
- Run disconnect for each selected agent, and each local worktree when using local mode. Revoke any interview sync and stop its watch process or host trigger first. Notes, backups, local ledgers and coordinator files remain. The last disconnection revokes the associated queue registration but cannot remove an external schedule. A missing checkout or a removed Node version may require manual removal of only the identified hook groups. Local excludes are retained to prevent accidental Git exposure.
- Test with `node --test test/*.test.mjs` and `node src/cli.mjs demo`. Test hosts with disposable profiles and synthetic preferences. Never upload private maps, credentials or host session logs.
