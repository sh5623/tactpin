# Connecting, moving and recovering work

Keep a local backup of the notes folder, the private ledger under `~/.tactpin/`, the active runtime and the host settings before an upgrade. Keep them out of the code repository. Run commands under the same home and selected coding-tool profile used to enroll the work.

## Before using 0.5 with a 0.4 installation

1. Stop periodic sync and remove the commands that you added to the scheduler. If you enabled an [interview connection](interviews.md), revoke it using the old CLI.
2. Disconnect every earlier project registration using the original executable path, agent and hook scope. Use the normal preview and apply sequence below. A 0.4 registration whose original Node executable moved can be disconnected with the reviewed 0.5 CLI when the saved hook matches the exact 0.4 template. It never runs the old command. If settings were customized, review the flagged entries before proceeding.
3. Use the 0.5 CLI for the next preview. A previous disconnect with 0.4 may have left a dormant project record. Either reconnect that same checkout with `setup`, or explicitly recover the ID as a standalone space first.
4. Inspect recipients, note destination, preserved edits and approved text. Old approved checks can apply to all work in that space. Use the same ID to retain the ledger. Confirm, then check the installed runtime, project and bot. Approve queue sync again if required.

The upgraded registry uses version 2. A 0.4 CLI cannot open it. This prevents a saved 0.4 command from accidentally reading a later connection. Older registrations must be disconnected before upgrade. To roll back, restore a matching backup of the registry, ledger, hooks and bot configuration together. Do not point an older engine at newer records.

## Disconnect a checkout

If a standalone bot link is active, review and run `transition --restore` for that link before attaching this space to Git. This avoids leaving a bot with a command for a space that is no longer standalone.

Preview first. During an upgrade choose the installed CLI of the original release. For manual or global delivery omit `--local` on **both** commands. The example assumes a trusted local Claude checkout.

```sh
cli="$HOME/.local/share/tactpin/releases/0.5.0/cli.mjs"
project="/absolute/path/to/checkout"
node "$cli" disconnect --project "$project" --agent claude --local
node "$cli" disconnect --project "$project" --agent claude --local --apply
```

- Removing one linked local checkout blocks context, handoffs and queue operations from that checkout. The remaining enrolled local checkouts retain their hook registrations.
- Each bot skill is bound to its original checkout and profile. Removing that checkout revokes the interview connection and removes just the unchanged project skill. An edited skill is preserved. A previously copied command fails even if another repository later uses the same path.
- When a bot must be connected again, `doctor` reports `bot.state = reconnect` and returns exit 2. Preview the same bot mode and folder with `setup` from a remaining checkout. Confirm the new target and check the generated skill. The previous schedule cannot operate this new enrollment. Review and approve its replacement separately.
- The last disconnection of a work ID restores the standalone space. Files, reviewed preferences, decision history, imported knowledge and inspection results remain available. Its hook scope, automatic fact permission and queue approval are revoked. Open a fresh worker when reconnecting.

```sh
node "$cli" context --space desk
node "$cli" status --space desk
```

## Recover an unavailable project

If the original checkout was moved, replaced or deleted, do not enroll its replacement until you have reviewed the original ID. Recovery also works for a fully disconnected 0.4 registration. It changes the registry and removes only unchanged managed skills. It leaves old hook settings alone and lists settings that may need manual cleanup. Newly occupied folders are never given the earlier notes. If an enrolled checkout is still available, disconnect there first.

```sh
node "$cli" init --id desk --recover
node "$cli" init --id desk --recover --apply --confirm TOKEN
node "$cli" context --space desk
```

Use the exact confirmation value from the displayed recovery preview after owner approval. Inspect `recovery.reviewOldSettings`, remove obsolete schedule commands and review any customized skills. Never delete user notes as a recovery step. To attach the standalone space to a new checkout, preview [setup](../INSTALL.md) with the same ID and approve the new scope.

## Receipts and private commands

Each registration has a new local identity. Repeating the same setup preserves that identity. Reconnecting issues a new one. The generated `--binding` value binds bot and queue commands to the work ID, repository, path, tool and profile. Keep this argument intact. It is a routing guard and does not authenticate a person. A missing or mismatched registration must stop the bot.

In automatic mode, an older connection's session receipt no longer counts as evidence for a new registration. In [manual mode](routing.md), use a fresh worker with an explicitly prepared handoff. There are no startup receipts to reuse.
