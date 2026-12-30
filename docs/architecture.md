# How a preference reaches a session

Tactpin 0.1 targets an individual using Claude Code or Codex CLI across multiple local Git checkouts. It answers a narrow question at startup. Which owner-approved project notes should this agent see here?

## Three independent locations

| Location | Contents | Who changes it |
|---|---|---|
| Reviewed checkout | Installer, documentation, tests and brand assets | Maintainers |
| `~/.local/share/tactpin/releases/0.1.0/` | Five runtime modules, copied as a set | Explicit installation |
| `~/.tactpin/` | Local registry, personal maps and working folders | Owner and authorized local agent |

The checkout can be deleted after installation. The separate runtime protects the startup command from a later edit to the checkout. It is not a sandbox. Anyone who can modify the installed runtime, its Node interpreter, Git executable or settings can alter behavior. Treat them as trusted local files. The runtime performs no network requests or telemetry. External agents can send any context they receive to their providers.

```text
~/.tactpin/
  projects.json        Registry schema 1, device-specific, no server
  areas/<id>.md        The only file included for a matching project
  judgment/            Personal decisions, for manual reference
  lessons/             Observations and supporting evidence
  loops/               Repeatable work procedures
  inbox/               Proposals awaiting review
  evals/               Private test cases
```

Only the registry and maps are automated in this preview. The other directories are empty to start. There is no transcript import, rule inference, account discovery, device sync or automatic migration. Secrets do not belong in this directory. If a second agent is connected to the same project, it receives the same map.

## Installation contract

1. **Plan.** Require an absolute path and an explicit adapter. Resolve the Git root, the canonical Git common directory and its filesystem identity. Refuse a conflicting local ID, an unknown pre-existing private directory or an overlapping destination. Parse the selected host's JSON and compute a single change. This phase does not write.
2. **Review.** The agent shows the owner the scope, paths, generated command and effect. Approval and interpretation of ongoing versus one-off preferences happen in the conversation. The CLI cannot authenticate who supplied a rule.
3. **Apply.** Stage a versioned copy of the runtime, lock the private registry and create a new map exclusively if needed. Back up pre-existing agent settings beside the original. Check the preimage and change only the matching SessionStart group. Publish the registration last. Existing maps are never rewritten by setup. Repeating setup without a rule is safe.
4. **Inspect.** Doctor compares the installed group with the generated command. It invokes that command with synthetic startup input and checks the complete response against the selector. A second input outside the project must return zero bytes. No map body appears in the report.
5. **Verify in host.** Only a fresh host session can demonstrate trust and actual delivery. Ask for the header's ID without allowing filesystem reads. A correct answer still does not establish that a model will obey every preference.

Setup is not a transaction across filesystems. An interrupted run may leave a staged directory, a settings backup, a local map, a stale lock or a hook without an active mapping. Never enable a partially registered map by guessing its owner.

## Selection contract

```text
SessionStart JSON on stdin
  → absolute cwd and selected profile
  → Git root is a listed worktree
  → common directory path + filesystem identity
  → exactly one approved local ID and agent
  → areas/<id>.md
  → UTF-8 size and example checks
  → hookSpecificOutput.additionalContext or zero bytes
```

Git origin names play no part. Linked worktrees share the map, including future worktrees. Other clones require their own enrollment. Moving or replacing a checkout, a changed mount or a changed Git directory identity may invalidate enrollment. The identity check reduces accidental reuse and is not an access-control boundary. Register only repositories whose worktrees you trust.

The rendered header and body together must fit **3,000 UTF-8 bytes**. An invalid, missing, empty, symlinked, example-marked or oversized map fails closed. A map created without a preference contains its project heading. Unmatched and malformed hook calls emit nothing and exit successfully. Use doctor to diagnose errors.

## Host adapters

| Host | User configuration | Last step |
|---|---|---|
| [Claude Code](https://code.claude.com/docs/en/hooks#sessionstart) | `$CLAUDE_CONFIG_DIR/settings.json` or `~/.claude/settings.json` | Review workspace trust and hooks |
| [Codex CLI](https://learn.chatgpt.com/docs/hooks) | `$CODEX_HOME/hooks.json` or `~/.codex/hooks.json` | Review and trust the command in `/hooks` |

The installer manages one profile per host in each home directory. It uses an absolute Node executable and absolute runtime path. A changed version, profile or edited group needs manual review. Plugins, TOML, system settings and other hook sources are outside the installer's control. Existing JSON is reserialized, preserving unrelated values for supported settings. Use ordinary strict JSON. Comments and duplicate keys are unsupported.

## Recovery and updates

- Run the read-only setup preview and doctor first. For a modified command, compare its source against the reviewed release. Never restore a whole backup over newer user settings without reviewing the diff.
- If setup stopped during a write, examine `.setup-lock` under the private root and any adjacent `.adapter.tmp` in the selected settings directory. Check that no writer is running before moving stale artifacts aside. Keep private maps and backups. Resolve any unexpected existing map before retrying.
- Disconnect each enrolled project with its **original** installed CLI before replacing Node or installing a different release. The final disconnect removes that host's group. Review the new release and reconnect without supplying a rule. To roll back, disconnect the new release first and use the prior reviewed version. This procedure assumes registry schema 1.
- A lost or renamed checkout can prevent CLI removal. Remove only the matching command group in the host's settings after reviewing it. Keep a private backup of the registry before manually retiring a stale entry. There is no automatic rebinding, cleanup or data deletion.

A preference is advice. The renderer flags a few obvious English and Korean phrases that grant permission to push, deploy, delete or bypass checks. It can miss paraphrases, flag restrictive wording or miss other languages. It rejects the whole map when it detects a match. This check is a lint rule. Git protections, review gates and user authorization stay with the systems that enforce them.
