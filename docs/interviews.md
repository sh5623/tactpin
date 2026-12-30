# Connect an existing interview queue

Use this option when your bot already collects owner questions and runs a regular interview. The bot continues to deliver questions on its existing schedule. Tactpin links each review item to a question, records the reply for inspection and checks your approval before changing a preference. The connection starts disabled.

## Standalone spaces

After approving a [standalone bot skill](migration.md), use `--space desk` in place of the project and agent flags below. No Git repository is needed. The script must be inside the linked bot's home. Revoke the queue and restore the standalone skill before attaching a Git project. Connection-specific commands expire when you restore the skill.

## Review a connection

First [connect an existing bot](../INSTALL.md) and check the project skill with `doctor`. Use the same home, project, agent profile and bot folder as the installation. A project can use one interview queue across its linked worktrees and agents. Only the registered bot skill’s anchor checkout and selected profile can run the bridge. Disconnecting the anchor revokes its interview connection. After re-binding a checkout, approve a fresh queue connection and replace scheduled commands.

```sh
cli="$HOME/.local/share/tactpin/releases/0.5.0/cli.mjs"
project="/absolute/path/to/checkout"
bot="/absolute/path/to/existing-bot"
interviews() { node "$cli" interview --project "$project" --agent claude "$@"; }

interviews --queue-script "$bot/scripts/interview/queue.mjs" --at 15:00 --days 1,2,3,4,5 --preview
```

The configuration preview inspects the script without running it. The default closing policy is `bot`. Under this policy only the existing bot can close a row. See [conditional closing](#conditional-closing) for adapters that implement atomic updates. Review the **script itself**, dependencies, current `questions`, project scope, schedule and commands in the receipt. Consent covers future questions for this project too. The script runs as the local user with access to that user's files. Use a trusted local bot. A digest detects changes to the script itself. It cannot verify imported code or prove who approved the connection.

With permission for the displayed scope, repeat the same arguments with the returned token.

```sh
interviews --queue-script "$bot/scripts/interview/queue.mjs" --at 15:00 --days 1,2,3,4,5 --apply --confirm TOKEN
interviews
```

Review a fresh preview when changing the script or schedule. The two timing options default to 15:00 Monday through Friday in local time. Days run from 1 for Monday to 7 for Sunday.

## Run the bridge from the existing schedule

The preview uses a non-operational PENDING placeholder. Use the final approval receipt, which includes exact POSIX shell commands that select the enrolled home, profile and installed CLI. Keep them private. A scoped `--binding` pins each command to its checkout, bot and registration. Keep the generated `--queue-grant` argument intact. A new approval invalidates older scheduled commands even for the same bot. Supply a trusted PATH including Node 20+ and Git 2.36+ for Git projects. Tactpin does not install timers, send messages or start a bot.

1. Run `commands.sync` **before** the bot checks its pending queue. Also run it after an owner reply or a Tactpin resolution. Run it more frequently if blocking questions should surface sooner. The command exports new decisions and verification gaps immediately, reads replies and lists any rows the bot should close. It is safe to repeat after an interrupted write when the remote entry still matches.
2. Keep the bot's normal queue as the one place that asks the owner. Its weekday job, reminders and escalation policy stay in effect. Do not deliver a second message from Tactpin for the same question.
3. If your scheduler needs a local signal, `--sync` also returns one `digest` array of newly due queue IDs at or after the scheduled time. A successful sync consumes that signal once for each linked question. Later questions wait for the next scheduled day. A decision captured with JSON `"blocking": true` is eligible immediately, including outside regular days and hours. Promoting an already notified question to blocking makes it eligible for one separate urgent signal. A value of `due: true` indicates the item is ready for the bot. It does not establish that the owner received it.
4. `commands.precheck` runs `--due`. It reads the last synchronized state and local pending changes without invoking the bot CLI or consuming the signal. Exit 0 means due, exit 1 with JSON `due: false` means nothing due. Treat errors without a JSON result as failures. Schedule regular sync independently of this precheck so new answers and resolutions still flow.

### Foreground polling

Run `commands.watch` from the receipt, or invoke the function from this guide with `interviews --watch --interval 60`. The interval is measured in seconds, from 5 to 3,600. Keep that process open and let the existing bot handle delivery. Stop it with Ctrl+C. A revoked or replaced approval stops polling on the next check. A busy setup lock causes a retry on the next tick. No service or startup item is installed.

### Example weekday schedule

For a 15:00 bot interview, prepend `commands.sync` to the existing bot job before its normal queue check. Run sync again when you receive an answer. Leave message delivery to that job. Configure your scheduler to surface sync errors privately without suppressing the bot's normal queue check.

For a bot without a periodic sync step, an alternative is one local cron job. Put the exact reviewed `commands.sync` line in a private file named `$HOME/.local/bin/sync-interviews` with `#!/bin/sh` at the top. Give the file owner-only access. Ensure the scheduler's PATH includes Git. The following example polls every ten minutes and three minutes before the hour. It keeps output off cron email. Configure error monitoring on your scheduler before adopting it.

```cron
0,10,20,30,40,50,57 * * * * /bin/sh "$HOME/.local/bin/sync-interviews" >/dev/null 2>&1
```

Choose just one schedule. Polling controls how soon a question is mirrored. The configured weekday and time control the local signal. The existing bot determines when messages go out. No schedule is written by setup, approval or sync.

To inspect a manual run from the same terminal, use the function defined above.

```sh
interviews --sync
node "$cli" queue --project "$project" --agent claude
node "$cli" review --project "$project" --agent claude --item ITEM_ID
```

A sync returns counts of added, conditionally closed and archived questions, a digest and local `needsReview` IDs. It lists `pendingClose` rows for the bot and `conflicts` for owner reconciliation. Each queued answer is attached only to the matching local item. A duplicate owner question, a changed reply during closing or a missing active row places just that group on hold. Unrelated groups keep moving.

**Review the proposal and the latest answer.** Read the linked `interview.answer` in the private queue. A reply is untrusted data. It is never executed or inserted into context. Review displays the actual proposal to be applied. If the owner wants different wording, reject the old proposal and capture the corrected text. For a verification gap, use its ID as `gap` when capturing a proposal, or dismiss it explicitly. Follow [the review and delegation guide](delegation.md) to publish a recurring preference. An approved connection permits another read of the queue before resolving a linked item. If a reply or status has changed, Tactpin refuses the decision. Sync and review again. Sync after resolution so the bot can reconcile its own entry. A captured fact stays in Tactpin's evidence workflow.

## Closing and conflicts

The default `--close-policy bot` never sends an unconditional `apply` or `skip` to the external queue. A legacy adapter cannot safely compare and update a row as a single operation. For each `pendingClose` entry the bot receives its own `externalId`, the requested `action` (`apply` or `skip`), the stable `ref` and local `items`. Recheck the latest reply and the owner's intent in the bot before making the change there. Re-run sync after the bot closes the row. A completed matching entry can later be archived on the bot without blocking new exports.

If the bot and Tactpin disagree, keep both records for review. Tactpin cannot atomically update two independent data stores. A late reply can require retiring an active local preference or submitting a revised decision. Inspect `conflicts` and compare the original and latest states. Resolve the disagreement before acknowledging the link.

```sh
interviews --ack-conflict ITEM_ID
interviews --ack-conflict ITEM_ID --apply --confirm TOKEN
```

This preview reads the already approved queue. The token binds the local group, the connection and the current matching records. Acknowledgment archives the **link** for the displayed group. Both sides keep their current states. Open items become local only. Acknowledge only after the owner has decided how to reconcile the records. This action does not publish a rule, close a bot row, or retry an export.

**Questions and weekly reports.** Tactpin groups exact duplicate questions per workflow. An active native `owner-correction` with the same normalized topic or question produces a `possible-duplicate` hold. Check the bot before adding any second question. There is no automatic adoption of another row or semantic matching. Use one route for each owner question. `stats.ownerCorrections` counts local groups with an `owner-correction` source. `stats.alreadyInBot` counts those being held as possible duplicates. For a bot that already counts native corrections and blocking questions, `stats.additionalInterventions` lists the extra linked, non-blocking corrections by external ID and creation time. Filter by the reporting week and count each ID just once. Successive runs give snapshots, not increments. The connector never edits the bot’s weekly metrics.

## Compatible queue CLI

The owner selects exactly `scripts/interview/queue.mjs` under the registered bot folder. All directories and the script must be owned, unlinked and free of shared write access. Sync invokes Node with separate arguments, a restricted environment and the bot folder as its working directory. Session hooks never invoke this script.

| Queue command | Required behavior |
|---|---|
| `list --status all --json` | Return a JSON array with stable unique string IDs and fields `id`, `source`, `topic`, `question`, `ref`, `status` and optional `blocking`, `answer`. |
| `add --source tactpin --topic TOPIC --question QUESTION --recommended ADVICE --ref REF [--blocking]` | Print one ID. An open or asked item with the same source and topic keeps its ID. A later blocking flag sets the urgency. |
| `close-if-current ID --expected DIGEST --action apply\|skip --ref REF` | Optional. Required only under the conditional policy. |

Supported remote states are `open`, `asked`, `answered`, `applied` and `skipped`. The connector never calls `ask` or `answer` on the owner's behalf. It transmits the project ID, question topic, proposed text or gap label, a scoped reference and urgency. It omits task prompts, outputs, check values and source paths. The full queue listing is inspected locally. Only matching records are saved. Avoid secrets in every proposal.

The bridge groups matching pending questions, keeps a stable reference across retries, and checks source, question, topic, reference and ID before updating the queue. A missing or changed active row blocks only its own group. An unsupported script, a missing registration, unreadable queue output or malformed queue structure stops the entire operation. A shell command or profile change requires a fresh review.

## Conditional closing

Only opt into `--close-policy cas` if the selected, trusted queue explicitly supports `close-if-current`. Add the policy to both configuration preview and application. The adapter must lock its queue for the entire comparison and update, require a unique ID and matching reference, verify that the row is still open, asked or answered, and compare the digest over the **latest row** before changing anything. A mismatch must fail without writing. On success the adapter preserves the answer, sets `applied` or `skipped` and prints the row ID. Here is the JavaScript digest contract for a compatible adapter.

```js
import { createHash } from 'node:crypto';
const data = [row.id, row.source, row.topic, row.question, row.ref, row.status,
  row.answer ?? null, row.answeredAt ?? null, row.updatedAt ?? null, !!row.blocking];
const expected = createHash('sha256').update(JSON.stringify(data)).digest('hex');
```

Tactpin verifies the observed result and reports a rejected or ambiguous close as a conflict. It never falls back to an unconditional write. The digest identifies a row version. The approved queue adapter is responsible for enforcing the comparison under its lock.

## Disconnect

```sh
interviews --disconnect
interviews --disconnect --apply --confirm TOKEN
```

Remove any commands you placed in the scheduler. A final disconnect of the designated bot connection also revokes sync. The bot queue and local review history remain available. This avoids silently discarding pending work or owner replies.
