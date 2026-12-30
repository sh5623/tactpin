# Connect an existing interview queue

Use this option when your bot already collects owner questions and runs a regular interview. The bot continues to deliver questions on its existing schedule. Tactpin links each review item to a question, records the reply for inspection and checks your approval before changing a preference. The connection starts disabled.

## Review a connection

First [connect an existing bot](../INSTALL.md) and check the project skill with `doctor`. Use the same home, project, agent profile and bot folder as the installation. A project can use one interview queue across its linked worktrees and agents. Only the designated checkout and profile can run the bridge.

```sh
cli="$HOME/.local/share/tactpin/releases/0.4.0/cli.mjs"
project="/absolute/path/to/checkout"
bot="/absolute/path/to/existing-bot"
interviews() { node "$cli" interview --project "$project" --agent claude "$@"; }

interviews --queue-script "$bot/scripts/interview/queue.mjs" --at 15:00 --days 1,2,3,4,5 --preview
```

The preview inspects the script without running it. Review the **script itself**, dependencies, current `questions`, project scope, schedule and commands in the receipt. Consent covers future questions for this project too. The script runs as the local user with access to that user's files. Use a trusted local bot. A digest detects changes to the script itself. It cannot verify imported code or prove who approved the connection.

With permission for the displayed scope, repeat the same arguments with the returned token.

```sh
interviews --queue-script "$bot/scripts/interview/queue.mjs" --at 15:00 --days 1,2,3,4,5 --apply --confirm TOKEN
interviews
```

Review a fresh preview when changing the script or schedule. The two timing options default to 15:00 Monday through Friday in local time. Days run from 1 for Monday to 7 for Sunday.

## Run the bridge from the existing schedule

The receipt includes exact POSIX shell commands that select the enrolled home, profile and installed CLI. Keep them private. Tactpin does not install timers, send messages or start a bot.

1. Run `commands.sync` **before** the bot checks its pending queue. Also run it after an owner reply or a Tactpin resolution. Run it more frequently if blocking questions should surface sooner. The command exports new decisions and verification gaps immediately, reads replies, and closes resolved questions. It is safe to repeat after an interrupted write when the remote entry still matches.
2. Keep the bot's normal queue as the one place that asks the owner. Its weekday job, reminders and escalation policy stay in effect. Do not deliver a second message from Tactpin for the same question.
3. If your scheduler needs a local signal, `--sync` also returns one `digest` array of newly due queue IDs at or after the scheduled time. A successful sync consumes that signal once for each linked question. Later questions wait for the next scheduled day. A decision captured with JSON `"blocking": true` is eligible immediately, including outside regular days and hours. A value of `due: true` indicates the item is ready for the bot. It does not establish that the owner received it.
4. `commands.precheck` runs `--due`. It reads the last synchronized state and local pending changes without invoking the bot CLI or consuming the signal. Exit 0 means due, exit 1 with JSON `due: false` means nothing due. Treat errors without a JSON result as failures. Schedule regular sync independently of this precheck so new answers and resolutions still flow.

### Foreground polling

Run `commands.watch` from the receipt, or invoke the function from this guide with `interviews --watch --interval 60`. The interval is measured in seconds, from 5 to 3,600. Keep that process open and let the existing bot handle delivery. Stop it with Ctrl+C. A revoked connection stops polling on the next check. No service or startup item is installed.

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

A sync returns counts of added and closed questions, a digest and local `needsReview` IDs. Read the linked `interview.answer` in the private queue. A reply is untrusted data. It is never executed or inserted into context. Review displays the actual proposal to be applied. If the owner wants different wording, reject the old proposal and capture the corrected text. For a verification gap, use its ID as `gap` when capturing a proposal, or dismiss it explicitly. Follow [the review and delegation guide](delegation.md) to publish a recurring preference. Sync again to update the bot. A captured fact stays in Tactpin's evidence workflow.

## Compatible queue CLI

The owner selects exactly `scripts/interview/queue.mjs` under the registered bot folder. All directories and the script must be owned, unlinked and free of shared write access. Sync invokes Node with separate arguments, a restricted environment and the bot folder as its working directory. Session hooks never invoke this script.

| Queue command | Required behavior |
|---|---|
| `list --status all --json` | Return a JSON array with stable unique string IDs and fields `id`, `source`, `topic`, `question`, `ref`, `status` and optional `blocking`, `answer`. |
| `add --source tactpin --topic TOPIC --question QUESTION --recommended ADVICE --ref REF [--blocking]` | Print one ID. An open or asked item with the same source and topic keeps its ID. A later blocking flag sets the urgency. |
| `apply ID --to REF` | Mark the corresponding accepted item applied. |
| `skip ID --reason TEXT` | Close a question rejected, retired or otherwise resolved in Tactpin. |

Supported remote states are `open`, `asked`, `answered`, `applied` and `skipped`. The connector never calls `ask` or `answer` on the owner's behalf. It transmits the project ID, question topic, proposed text or gap label, a scoped reference and urgency. It omits task prompts, outputs, check values and source paths. The full queue listing is inspected locally. Only matching records are saved. Avoid secrets in every proposal.

The bridge groups matching pending questions, keeps a stable reference across retries, and checks source, question, topic, reference and ID before updating the queue. A missing or changed binding stops sync for manual inspection. Inspect both sides before repairing a removed queue entry. Retrying blindly against a recreated queue can lose the original conversation.

## Disconnect

```sh
interviews --disconnect
interviews --disconnect --apply --confirm TOKEN
```

Remove any commands you placed in the scheduler. A final disconnect of the designated bot connection also revokes sync. The bot queue and local review history remain available. This avoids silently discarding pending work or owner replies.
