# From a local preview to a dependable release

The user should be able to send one repository link to a local coding agent, answer one short question about their work and get the right context the next time they open that project. Opening a URL in an ordinary browser cannot install a local hook.

## 0.1 · Smallest installable version

- [x] Separate the downloadable source, a reviewed version of the runtime, and the owner's personal files.
- [x] Select the correct project without uploading or modifying the target repository.
- [x] Show a settings preview, connect one agent and verify the local SessionStart command. Disconnect without deleting knowledge.
- [x] Provide a disposable demo and regression tests, including negative controls for unrelated checkouts and profiles.
- [ ] Observe the full journey in real, trusted Claude Code and Codex CLI sessions on each supported OS. Keep host versions and any unmet prerequisites in the report.

The CLI does not read previous sessions, manage a fleet of agents, train a model or enforce a deployment policy. Only recurring preferences belong on a map. One-off decisions stay in the current conversation.

## 0.2 · Activation and recovery

1. **Install journey.** Give the link to five first-time users. Observe a clean install, a skipped preference, a second project with a conflicting rule, adding a second host and revoking it. Record time to first correctly scoped answer, confusion and manual steps. No telemetry by default.
2. **Host matrix.** Use two separate test profiles with fictitious data. Record the CLI version, trust state, hook execution and result for startup, clear, resume and compaction where supported. Verify that disabling the hook stops subsequent delivery. Check a linked worktree and an unrelated clone. Never automate trust approval.
3. **Repair.** Add a read-only inventory, an explicit rebind flow for moved checkouts, stale lock recovery and a preview of the settings diff. Reject an unconfirmed rebind even if repository names match.
4. **Upgrade.** Stage a second reviewed runtime. Compare the current hook with the installed receipt. Show a replacement plan. Change only an unmodified group and retain the last known good runtime. Recheck delivery and give the user the trust step. Test interrupted writes and rollback against both data and settings fixtures.

Proposed gate: four of five users complete the first connection within five minutes. A single instance of cross-project delivery, silent preference replacement or lost user configuration blocks release regardless of speed.

## 0.3 · Make a correction reusable

| Event | Owner choice | Persistent result |
|---|---|---|
| One exception | This task only | No addition to a map |
| Stable preference | This project | Preview a single Markdown diff with its scope and source |
| Multiple projects | Only selected projects | Show the exact set before applying |
| Conflicting advice | Review | Keep the existing rule until the owner decides |
| Obsolete rule | Retire | Show where it stops applying and how to restore it |

Implement proposals in the private inbox. Store origin, project ID and status. Do not merge similar questions across projects. Require unambiguous confirmation before promotion. Verify the exact line in rendered output before calling the map updated. Preserve the distinction between a configuration change and a model following the change.

Build a small optional replay runner. Test opposite defaults, a one-off override, a fresh prompt, no map, a different checkout and both orders of the same choices. Separate missing context, incorrect decisions and unneeded questions. Add a control using native host instructions alone.

Proposed success measure: fewer repeated explanations per ten comparable tasks, with no rise in missed required confirmations. A low question count by itself is not success. Only publish synthetic or explicitly cleared cases.

## Later · Other clients and teams

Consider a read-only MCP adapter when three pilot users identify a client without local filesystem access as their primary blocker. Bind it to an explicit project and return the smallest permitted result. Keep server-side authorization, path confinement, revocation and transport review separate from prompting. Avoid arbitrary file reads, universal write tools or a remote account requirement in the local installer.

Team rules and shared approvals require separate ownership, audit and rollback design. An interview queue, dashboards and automation recipes remain optional. A personal preference never confers permission to act on an external system.
