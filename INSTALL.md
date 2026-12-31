# Install Tactpin 0.7.0

Use a reviewed **complete local package**, Node.js 20+ on macOS or Linux, and a private directory on one local device. Preserve the user's current directory. When given only a link, ask what they want to do. Verify that `--version` reports `0.7.0` before making changes. Keep the supplied local version throughout setup. [0.5 recovery and uninstall](INSTALL-0.5.md) use the old entry point. [한국어 이전 안내](docs/personal.ko.md)

## Pick one entry point

Download [Tactpin v0.7.0](https://github.com/sh5623/tactpin/releases/tag/v0.7.0) or check out the `v0.7.0` tag. For a ZIP, compare its SHA-256 digest with [the checksums](https://github.com/sh5623/tactpin/releases/download/v0.7.0/SHA256SUMS.txt) before extracting it. Keep the whole folder together.

- Local package. From the unpacked source or skill directory, set `engine="$PWD/src/tactpin.mjs"`. From another working directory, use the equivalent absolute path. For a local marketplace ZIP the engine is under `plugins/tactpin/src/tactpin.mjs`. The root skill or [plugin skill](skills/tactpin/SKILL.md) guides the conversation.
- Local plugin. Give the host the unpacked **marketplace** directory. In Codex CLI use `codex plugin marketplace add /absolute/path/to/marketplace` and `codex plugin add tactpin@tactpin-local`. In Claude Code use `/plugin marketplace add /absolute/path/to/marketplace` then `/plugin install tactpin@tactpin-local`. The package includes both manifests. Start a fresh conversation, invoke Tactpin, and name one job.
- Disposable trial. Run `node "$engine" try` before installing. The sample uses a private temporary home, two named connections and synthetic outputs.

Loading the plugin exposes onboarding. It does not grant access to other profiles or install a scheduled job. The skill runs the following steps using the bundled CLI. Do not copy user text into shell syntax. Pass a single JSON object via stdin. Use the synthetic examples below when rehearsing.

## First job

Check for an existing device registration first. [Upgrade 0.6](#upgrade-from-06) separately. For a new workspace, ask what work to start with. Use the owner's language, a readable title and a stable ASCII ID. The owner can choose an unused absolute folder with `root`. The parent must exist outside Git. With no bot, the current host gets a manual connection. Request a host skill or hook explicitly if needed.

```sh
node "$engine" --version
printf '%s\n' '{"work":"weekly","title":"Weekly report","id":"writer","host":"claude","lang":"en"}' | node "$engine" start
```

Before confirming a preview, show the owner the full effect, including files, connection, destination, roles and any content to publish. On approval, repeat the same JSON in the same field order with the returned `confirm` field added. A stale token means review again. Do not auto-confirm, store tokens in a script, or treat a bot's reply as permission. Local confirmation protects the plan from drift. Any program running as the owner could invoke the owner CLI, so it is not an access boundary between untrusted processes.

The applied response supplies `root`, `runtime`, and `connection`. Open `Start.md` and the first work note. Keep the installed runtime even if the download is removed. Set `engine` to the returned path for all further commands. The default is `$HOME/.local/share/tactpin/releases/0.7.0/tactpin.mjs`. Run `node "$engine" status` with empty JSON to recover local receipts. Never paste device receipts into a repository.

Tactpin creates `Start.md`, `Work/` and `Inbox/`. `Sources/`, `Records/` and `Shared/` appear as you import documents, review decisions or share rules. Managed folders use English names in both language modes. Use an English `group` when you want an exact group folder name. Common Korean group names map to English equivalents. Other custom names can produce a stable `Group-…` folder. Titles and source paths keep their original spelling.

## Upgrade from 0.6

Use `upgrade` on the **new package** with an intact 0.6.0 or 0.6.1 folder in `from` and an unused, separate directory in `root`. The destination parent must exist. Include the hidden ledger in your backup. For a rehearsal use an isolated home with no registration and a private copy of the whole old folder.

```json
{"from":"/absolute/previous-folder","root":"/absolute/new-folder"}
```

Review the file list, approved passages, active rules and registration change. After owner confirmation, Tactpin copies registered work notes and imported libraries, builds English folders and regenerates the views. The original folder stays intact. Other personal files and edits to generated views remain in that folder. Check custom links and move any extra notes deliberately.

On the original device this operation replaces its active registration. It requires a matching source, only local manual connections and no trusted observation feeds. Review the private registration backup path in the preview. For other setups keep the old host running and use an isolated home for the copy, or disconnect with the previous CLI after approval. The new copy starts without host connections, queue routes or observation permissions. Reconnect the chosen hosts explicitly. Use `restore` for a full-folder recovery preserving its layout. Use [0.5 recovery](INSTALL-0.5.md) and the `legacy` workflow below for an earlier device.

## Connect tools and bots

Use `start` for the first job or add more with `connect` after setup. Use an actual profile or bot folder selected by the owner. No automatic account discovery. A work may have many connections. Each uses an independent ID including when hosts match. For a second work preview `work` with the new `work`, `title` and optional `group`. Connect the intended tools to it explicitly.

| Goal | Example JSON for connect |
| --- | --- |
| Agent only | `{"id":"review","host":"codex","works":["weekly"],"roles":["read","verify"]}` |
| Existing bot, private guide | `{"id":"ops","host":"claude","mode":"existing-bot","delivery":"skill","invocation":"direct","path":"/absolute/bot","works":["weekly"]}` |
| Prepare a new bot | `{"id":"reports","host":"claude","mode":"new-bot","works":["weekly"]}` |
| Agent skill | `{"id":"desk","host":"claude","delivery":"skill","invocation":"explicit","description":"Use when I request the weekly Tactpin brief.","path":"/absolute/profile","works":["weekly"]}` |
| Scoped startup | `{"id":"coding","host":"claude","delivery":"hook","path":"/absolute/profile","projects":["/absolute/project"],"works":["weekly"]}` |

Default roles are `read`, `propose`, `delegate`, `verify` and `notify`. Narrow the list when possible. A skill or hook requires `read`. Bots use skill delivery. A new bot is a local folder with role files and a skill. Open it in the chosen host. An existing bot keeps its own roles, memory and schedules.

### Control skill discovery

With `delivery:"skill"`, choose `invocation` before installation. The optional `description` is a single line of up to 400 characters. The default leaves work names out. Multiple-work examples require the user-selected work ID in place of `SELECT_WORK_ID`.

| Invocation | Behavior |
| --- | --- |
| `direct` | For an existing agent or bot, write `.tactpin-links/<id>/CONNECT.md` under its selected path. Open this guide deliberately when using the connection. No file is installed under `skills/`. |
| `explicit` | Default. Write `skills/tactpin-<id>/SKILL.md` with `disable-model-invocation: true`. Check whether the chosen host honors it. |
| `automatic` | Let the host select a skill by description. Test a matching request and an unrelated request. |

Use `direct` when the host's automatic selection is unsuitable. New bots support `explicit` or `automatic`. An edited link fails its integrity check. To change the description or mode, preview `disconnect` and then reconnect with the intended options. Review new receipts and routes.

### Route several projects through one hook

Create both work IDs first. Register one profile hook with `connect`, then repeat for each additional profile using a distinct ID and path. Use a Claude or Codex profile directory outside Git. The following example enables two optional features. Omit both unless the owner needs them and approves their scope.

```json
{
  "id": "development",
  "host": "claude",
  "delivery": "hook",
  "path": "/absolute/profile",
  "roles": ["read"],
  "works": ["weekly", "orders"],
  "projects": ["/absolute/reports", "/absolute/shop"],
  "projectWorks": {"/absolute/reports": "weekly", "/absolute/shop": "orders"},
  "linkedWorktrees": true,
  "pluginRoots": ["/absolute/shared/plugins"]
}
```

- List 1–32 distinct trusted project directories. `projectWorks` maps every path exactly once and must cover every enrolled work. For one work the map is optional. A project name or Git remote alone cannot select a work.
- `linkedWorktrees:true` includes verified linked checkouts for those Git roots, including future ones. Register each common Git directory once. Use it only if all linked checkouts are trusted. Without it, only the selected directories and their ordinary subfolders qualify.
- Claude profiles can share a plugin cache. In `pluginRoots` list the exact, owner-controlled real directories behind the shared `plugins` aliases, up to 16. Supply absolute, canonical paths. A nested symlink, unreviewed location or conflicting startup provider can still block delivery. Do not point this option at an entire home or grant write access to others.
- Keep the existing provider while trying manual delivery. After approval, pause competing startup delivery for the selected scope and preview the hook. Review all routes, profile settings and backups. A conflict at an enrolled root can silence the profile hook. Test each root, a subfolder, a linked checkout if enabled and an unrelated clone with the same name. Only the intended work should appear, once. A brief above 3,000 UTF-8 bytes including the header produces a short retrieval notice. Fetch `context` before work.
- To change the map, preview disconnection and reenrollment of the one profile hook. Retest every project sharing it. To roll back, remove the new connection and restore the previous provider after verifying the settings.

## Share a correction

Run `node "$engine" ACTION` with JSON on stdin. Include `work` on every work request. A tool acting as a connection also includes its `by` ID and current `generation`. Owner actions omit both. Examples show only additional fields.

1. Fetch `context`. Send `ack` with the returned `revision` to record receipt. Use `sources` with a listed `library` and `key` to read an approved reference. Acknowledging receipt is separate from checking the result.
2. Submit `propose` with `{"topic":"priority","text":"Show order failures first","checks":{"before":[["Order failures","Search delays"]]},"source":"owner feedback"}`. Keep topic names stable. For an edited note, the owner can use `note` with topic, first and last line numbers. The default kind is decision. A fact requires source and a future ISO UTC expiry.
3. Review `questions`. The owner previews `resolve` with question ID, proposal ID and choice. Choose `always` to keep it, `once` with a target connection ID for a single explicit handoff, or `keep` to decline. To share an ongoing rule, enumerate every work in `works`. Check the selected text and checks then confirm. A one-off receipt supplies an exception ID.
4. Run `delegate` with `{"to":"writer","task":"Report 7 search delays and 2 order failures"}`. Pass the last context revision as `observed` to reject stale work. Supply `once` for an exception or `proposals` for a provisional draft. An owner may opt in to retaining the answer with `retain:true` after preview. Give the returned `prompt` to the authorised worker. Tactpin does not start the model.
5. Run `verify` with the returned task ID and exact output. Check facts separately. Keep stale, unchecked and provisional outcomes out of success claims. If the decision changes, use the same output again for a recheck marked `needs-evidence`. Without retention the ledger only has its digest.
6. Run `health`. Record owner review via `feedback` with task and a boolean `corrected`. For repeated failures inspect the question, propose a correction or explicitly keep the existing rule. Use `retire` with a rule ID and optionally a previous revision number in `restore`. These owner operations require confirmation.

## Collect notes and review the week

Use `capture` for a private observation. The owner or a connection with `propose` can submit `{"work":"weekly","topic":"Order","text":"Action items were hard to find."}`. Connections also supply `by` and `generation`. This writes a Markdown note immediately under `Inbox/weekly/` and opens no question.

Run owner-only `weekly` with `{}` or `{"work":"weekly"}` to see memo IDs, possible conflicts, links, review dates, missing checks and outcomes. Preview `triage` with `work`, `memo` and `choice` of `held`, `reviewed`, `archive` or `propose`. For the last choice supply a proposed `text` and a `topic` if the native memo has none. A separate `resolve` controls adoption. Imported inbox items retain their source restrictions. See [weekly review](docs/inbox.md) for the full flow. No scheduler is installed.

## Questions and observations

Preview `route` with `to` identifying one notification connection or null. The selected connection reads `questions`, reserves a question with `claim` and its question ID, and only after authorized delivery records `delivered` with the question and claim ID. Uncertain deliveries stay blocked. The owner checks the channel before using `release` with question and `reviewed:true`. Use the existing host schedule. Keep one sender per work. Tactpin groups questions by work and normalized topic. Check for similar questions already pending in the bot’s own queue before enabling sync.

For an existing bot with a local interview queue, include its absolute trusted `script` path under the selected bot directory in the route preview. The preview never invokes it. This permission covers future questions in that work. Review the script and dependencies before confirmation. Keep the returned queue grant on the device. The bot may then run `sync` with work, by, generation, grant and a question ID using its existing schedule. The adapter runs the approved Node module with `list --status all --json` and, only for missing open questions, `add --source tactpin --topic … --question … --recommended … --ref …`. The script must return a stable string ID and list matching rows. An interrupted add is reconciled by reference. Read the reply in `questions`. It cannot grant approval. The existing bot owns closing a queue row when pendingClose is true. Never use both sync and manual delivery for the same question. Preview route with a null to value to revoke access, and stop the host schedule. No timers are installed.

A queue may already contain a question that predates this connection. During `sync`, Tactpin compares normalized wording, including a standalone question or the sole proposal under the same topic. A matching row from a bot or another Tactpin installation sets `status` to `review-needed`. It stays with its original sender. Inspect the existing IDs before resolving anything. The response gives the current match count and up to eight IDs. Even closed rows can trigger review. Only the owner can use `release` with `reviewed:true` for a pending question. A retry still checks the queue. Different wording needs human comparison.

For a numeric metric, preview `trust` with work, topic, absolute JSON file, field, unit and ttlHours (1–720). The source must have a finite number in that field and an ISO `observedAt`. The host can invoke `observe` for that work and topic to accept only newer, unexpired observations. Revoke the source with `trust` and `revoke:true`. Retire the current observation separately if needed.

## Stdio MCP

Use Node as the command and the following arguments in a trusted client's local settings. Keep the same home as the installation.

```json
["/absolute/path/to/tactpin.mjs","mcp","CONNECTION_ID","GENERATION"]
```

The connection provides `tactpin_context`, `tactpin_ack`, `tactpin_sources`, `tactpin_propose`, `tactpin_capture`, `tactpin_delegate`, `tactpin_verify` and `tactpin_health`. Each call rechecks the registration and work. No owner operations are exposed. Manual tools without a live integration can receive a reviewed excerpt explicitly. Never claim automatic synchronization for manual handoffs.

## Import, recovery and removal

1. Preview `import` with work, a unique `library` ID and `from` pointing to a separate Markdown library. Check counts, omissions and links. Optionally map selected source areas to existing work IDs or create notes with a field such as `"map":{"shop":{"id":"orders","title":"Orders"}}`. Unassigned sources stay with the original work. Preview `assign` with the original work, library, selected keys array and target work to change their placement independently of grants. No code, settings, credentials, timers or grants are imported. Run `audit` with the same fields to compare, then omit from to inspect the independent copy. Review `sources` with work, library and optionally query or key.
2. To share a reference preview `publish` with work, library, key, optional target work and first/last lines. See [passage controls](#share-separate-passages) before replacing or revoking an existing selection. To create a proposed rule instead, use `adopt` with work, library, key, first, last and topic. Resolve it in the work returned by adopt.
3. For 0.5 private history, preview `legacy` with work, library, previous project ID in `project` and prior private directory in `from`. Inspect `history`. Use `reuse` with library, work, item ID and original workflow for one previously applied item. Prior checks are historical and never counted as current outcomes. Use a separate ID for source files.
4. Use `refresh` to rebuild views after moving work notes. Preserve work_id. If a generated view was edited, back it up and move it aside before refreshing. Include the whole folder including hidden .tactpin/state.json in a private backup. Copy it to a new device and preview `restore` with the absolute root. Review active rules and references before confirming. Reconnect and reauthorize each device. Do not merge live folders or omit the hidden ledger.
5. Preview `disconnect` with the connection ID in `id`. Revoke any external schedule in its host. Modified skills are preserved for review. Do not delete a prior engine until its links have been disconnected. An interrupted write that leaves inconsistent ledgers blocks delivery. Inspect the backup and restore in a clean environment. Remove a stale device lock only after checking no process is writing.

Keep older versions independent until a full work cycle has been compared and the owner has authorized switchover. Full-folder backup and fresh enrollment remain necessary for recovery.

## Review a complete library

Use the original import work and library in owner commands. Review before publishing. `coverage` reports each path, digest, target and warning. Providing the proposed entries additionally lists missing, changed, duplicate and new paths in drift. Compare the original folder with audit and from when available. An inferred area without an explicit placement appears under suggested.

Submit `organize` with work, library, works and entries on stdin. Each new work has id, title and optional group. Include every imported path exactly once. Each entry requires path, hash, target, mode and reason. Related work IDs in related aid navigation and define eligible destinations. This operation never activates rules, hooks, schedules or grants.

Choose reference, decision or procedure for reviewable excerpts. Candidate, private, archive and case (lowercase in JSON) remain owner-only. Entries with local-path, large-page or check-evidence findings require reviews with reason, action and note. Choose mask or example for paths, segment for length and supported for corroboration. A hold works for any of the three. Use a different page's path, hash and line in evidence for corroboration. Add holds with first, last, note and optional evidence for conflicting passages. Machine-specific paths cannot be exempted as examples. Oversized lines, held ranges and passages over 3,200 bytes cannot be published verbatim.

Show the exact preview before confirmation. Review the generated migration page. Recheck coverage and audit after restoring a private copy. Revoke existing grants and resolve or retire conflicting proposals before reclassification. A previously reviewed source defaults to its assigned work.

## Share separate passages

With `publish`, `first` and `last` are inclusive and count from line 1. Use the original library work and an explicit recipient in `target`. For example, once you have checked the actual key and recipients, preview and confirm these as **two separate requests**.

```json
{"work":"weekly","library":"first","key":"0001","target":"orders","first":2,"last":3}
```

```json
{"work":"weekly","library":"first","key":"0001","target":"orders","first":6,"last":6}
```

Both passages remain visible to `orders`. Lines 4–5 stay private. Repeating an identical interval keeps a single copy. Other overlaps are rejected. Use `replace:true` to replace the entire selection for that document and work with one range. Use `revoke:true` with the exact original endpoints to remove one selection, or omit both endpoints to withdraw all ranges for that document and work.

Read back `sources` as each intended connection using its `by`, `generation`, receiving `work`, `library` and `key`. Check the returned text and, for several selections, the `passages` array. Verify excluded lines stay absent. A count of successful calls alone cannot prove coverage.

## Refresh imported evidence

Use `audit` with `from` to compare the source and archive. To preview an `update` use the original library ID and work, with the full current source directory.

```json
{"work":"weekly","library":"first","from":"/absolute/source"}
```

1. Review additions, changes, removals, dependent pages and the proposed withdrawals in `suspended`. Check exclusions carefully before treating missing pages as intentional. Keep the same import format and omit `map`. Never edit an archived source in place.
2. After approval a changed library gets its own edition. `coverage` lists the current index, earlier editions and pages awaiting review. Unaffected material retains its approvals. Decisions, exceptions, proposals and grants tied to changed evidence can be withdrawn. A new edition never approves its own text.
3. Preview `organize` with `partial:true` and complete entries for the pending pages you intend to review. Recheck hashes, line numbers, evidence and prior holds. Carry a hold forward or document why it can be lifted in `releaseHolds`. Keep private, case and other withheld pages out of circulation.
4. Review and republish selected passages. Reapprove any needed instructions via `adopt` and `resolve`. Fetch fresh context, retrieve the references as each recipient, and compare a new handoff. The original folder is only consulted when you explicitly supply it.
