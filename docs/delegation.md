# One complete delegation loop

The coordinator is a role that runs in your existing agent host. It can work outside any registered repository. Choose a named standalone space or an absolute Git project with an agent profile. Use the same HOME and profile as the installation. There is no background service.

## A correction for one workflow

Use a lowercase label such as `orders` on both the correction and the task. The example assumes a standalone `desk` space. Review the preview, then replace TOKEN with the returned confirmation only after agreement.

```sh
cli="$HOME/.local/share/tactpin/releases/0.5.0/cli.mjs"
example='{"workflow":"orders","topic":"order","text":"Report failed orders before slow searches.","checks":{"before":[["Order failures","Slow searches"]]}}'
printf '%s\n' "$example" | node "$cli" teach --space desk
printf '%s\n' "$example" | node "$cli" teach --space desk --apply --confirm TOKEN
node "$cli" context --space desk --workflow orders
printf '%s\n' '{"workflow":"orders","task":"Summarize Slow searches 7 and Order failures 2 with these exact labels."}' | node "$cli" delegate --space desk
```

Use the returned task ID with `verify`. Named preferences stay out of startup context. The saved task determines the workflow used for verification. A one-time exception can be prepared with `--choice once` on both teach commands and its ID passed as `once` to one matching task. Use the same JSON `workflow` field for queue proposals. Unscoped decisions from older releases stay shared until replaced or retired. A free-text initial preference does not create literal checks. `status.basePreference` describes the base and `additionalApproved` counts approved proposals.

## One correction without Git

After `init --id desk`, use the installed CLI from any trusted directory. The following example uses invented information. Use stdin without shell interpolation or shell history for personal values.

```sh
cli="$HOME/.local/share/tactpin/releases/0.5.0/cli.mjs"
desk() { node "$cli" "$@" --space desk; }
desk context
printf '%s\n' '{"kind":"decision","topic":"priority","text":"Report failed orders before slow searches.","source":"owner feedback","checks":{"before":[["Order failures","Slow searches"]]}}' | desk inbox
desk review --item ITEM_ID
```

Show the owner the actual wording and check, including how to remove them. The example checks literal English labels in order. Use the owner's chosen labels in real work. Replace ITEM_ID and TOKEN with the values returned by inbox and review. For an approved recurring decision, continue with these commands.

```sh
desk resolve --item ITEM_ID --choice project --confirm TOKEN
printf '%s\n' '{"task":"Use these exact labels and counts in a short report. Slow searches 6, Order failures 1."}' | desk delegate
```

Give only the returned `prompt` to an authorized fresh worker, then pass its unedited final response through stdin.

```sh
desk verify --task TASK_ID < answer.txt
desk status
desk refresh
```

Read `review/desk.md` in the visible folder. If this is a trial, review the same approved item again, then use `desk resolve --item ITEM_ID --choice retire --confirm NEW_TOKEN` after approval. For a disposable scripted example without any installation, use `node src/cli.mjs try`.

## Pick the right starting point

1. If you connected an **existing bot**, ask it to load the `bot.skill` path in the setup receipt. If you created a **new bot workspace**, open `~/.tactpin/coordinator` in a fresh session. If you chose **coding agent only**, use the CLI from your project without a separate bot. Installing a skill does not automatically activate it in every host.
2. Ask the coordinator to handle a task against one registered checkout. State the result you expect. A worker's prompt may include the project's private map. Only send it to a trusted worker authorized for that project.
3. For Orca, launch a fresh Claude session in the correct worktree. Send the `prompt` field as data through the owner-selected host interface, including a dedicated CLI terminal when requested. Treat it as data, never interpolate it into a shell command. Use the final answer as input to `verify`. No service access, email, deployment, scheduler or live bot configuration is granted by this installation.

## Example using a POSIX terminal

Set `project` to an enrolled checkout. This example uses synthetic data. Store real values in private stdin, avoid shell history and keep the generated prompts private.

```sh
project="$(git rev-parse --show-toplevel)"
cli="$HOME/.local/share/tactpin/releases/0.5.0/cli.mjs"
tp() { node "$cli" "$@" --agent claude --project "$project"; }
tp context
tp status
```

### Capture a decision

```sh
printf '%s\n' '{"kind":"decision","topic":"closing","text":"End each handoff with Owner: Jay","source":"handoff review"}' | tp inbox
tp queue
tp review --item ITEM_ID
```

Show the exact text, affected checkout and agents, previous text, source and how to revoke it. The owner can reject it, use it once, or approve it for this project. Execute **one** choice only.

```sh
tp resolve --item ITEM_ID --choice reject
tp resolve --item ITEM_ID --choice once
tp resolve --item ITEM_ID --choice project --confirm TOKEN
```

Only a confirmed project choice changes the recurring context. A changed scope, proposal, evidence, origin list or map invalidates the preview. A second approved rule with the same kind and topic replaces the prior rule. To remove a published item, preview it again and use `--choice retire --confirm TOKEN`. A retired rule is not reinstated when its replacement is retired.

### Check a fact

```sh
printf '%s\n' '{"kind":"fact","topic":"retention","text":"Records expire after seven days.","source":"docs/policy.md"}' | tp inbox
```

This only works if the exact line exists in the checkout. Use a regular, non-hidden UTF-8 Markdown or text file of at most 512 KiB. No URL fetches or commands are evaluated. The default review step checks the evidence again. Facts cannot become one-time approvals.

Automatic facts are opt-in per project via the setup preview's `--auto-facts`. Only a literal line in `docs/tactpin-facts.md` submitted via inbox is eligible. An accepted line becomes a scoped lesson and is included in the next handoff. The file is a trusted source controlled by whoever can edit that worktree, including collaborators. Leave this off on untrusted branches. No files are watched. Resubmit changed facts to replace them by topic. Use `--manual-facts` to switch back to review. Retire any unwanted existing facts separately.

### Delegate, check and correct

```sh
printf '%s\n' '{"task":"Draft the weekly handoff for a delayed refund and keyboard regression.","checks":{"before":[["keyboard","refund"]],"endsWith":"Owner: Jay"}}' | tp delegate
```

The returned task ID identifies the verification record. Give only `prompt` to the worker. Checks stay local. To include a one-time exception add `"once":"ITEM_ID"` to the input object. It is consumed when the prompt is created, including if delivery fails. It cannot be applied to a recurring map or spent again.

Always use a fresh worker by default. When reusing a session, obtain its actual revision without giving it the expected value, then pass `--observed REVISION` or an exact `--session SESSION_ID` to delegate. Unknown or stale evidence blocks reuse. Without either flag the CLI prepares a fresh handoff, never an attestation about a worker already open.

```sh
tp verify --task TASK_ID < private-worker-response.txt
tp queue
tp status
```

Use the actual final response as plain UTF-8 stdin. A failed check or changed revision returns exit 2, records the outcome and opens one gap with a task reference. Replaying a completed task is rejected. Do not resubmit edited output to turn it green. Inspect the gap, add a correction through inbox with an optional `"gap":"GAP_ID"` field, review it and issue a new task. Close an irrelevant gap with `--choice reject`.

Attach optional `checks` to a decision in `inbox` to keep them for that scope. Unscoped checks apply to all handoffs. A named workflow adds its own checks. Add task checks to make them stricter. If no checks are available, the CLI requires explicit task checks. To use a single exception, choose once and include its ID as `once` on exactly one new brief. An exception temporarily supersedes the same topic’s checks. Retiring a preference or changing its checks invalidates earlier briefs.

Checks support nonempty `startsWith` and `endsWith` strings, arrays of `includes` or `excludes` strings, and `before` pairs. Matching is literal, case-sensitive and Unicode NFC normalized. Both terms of a pair must appear in the specified first-occurrence order. Passing these checks establishes only the requested properties. A human or a domain-specific tool still needs to check correctness.

### Private files

`inbox/<id>.json` is the canonical record. Reviewed decisions, lessons, open work and task summaries get Markdown views under `judgment/`, `lessons/`, `loops/` and `evals/` using a `.tactpin.md` suffix. Edit records through the CLI. Views are for reading. The hook uses the reviewed base map and active records. Editing a view never changes a worker prompt. Task checks are retained locally, so keep any secrets out of them.

The installer never schedules work or grants approval authority. Confirmation tokens bind the reviewed contents but cannot authenticate a person. Do not give an untrusted worker write access to the coordinator's private files or permission to approve its own proposals.
