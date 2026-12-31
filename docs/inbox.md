# Weekly review

An agent can leave an observation when a task ends. The owner can edit the Markdown, hold it for more evidence or turn one statement into a proposed lesson. Only the owner’s later decision can change the guidance a worker receives.

Run each action with the installed runtime, passing one JSON object on standard input. The examples below use a work named `meetings`. Follow the [setup and confirmation steps](../INSTALL.md) first.

## Leave a private memo

Use `capture` with the work ID, the observation and optional topic and source. Give each observation a unique `requestId` so a retry can safely recover the original receipt.

```json
{"work":"meetings","requestId":"retrospective-42:1","topic":"Order","text":"Readers missed the next steps at the bottom of the notes.","source":"Team retrospective"}
```

A connected tool needs the `propose` role and the registered `by` and `generation` values. MCP supplies these values for `tactpin_capture`. Each new observation writes a distinct file under `Inbox/meetings/`. A successful response returns the memo ID and relative path. It opens no question and does not send a message. Keep credentials out of the text. Keep the entire folder private.

You can also write `Inbox/meetings/retrospective.md` in your editor. A note directly in `Inbox/` can set `work_id: meetings` in its front matter. An unassigned note requires a work ID when you review it. Reserve `Inbox/README.md` for the generated introduction. Tactpin accepts simple `topic`, `created` and `source` fields in front matter. File contents cannot assign reviewer approval.

### Concurrent workers and retries

Use a new opaque ID per memo, such as a UUID. An ID is 1–128 ASCII characters, starting with a letter or digit. Subsequent characters can include a period, underscore, colon or hyphen. The ID is scoped to this work and sender registration. Connecting again creates a new generation and a separate scope. Without an ID, each accepted capture creates a new file.

Keep the original request in the sender’s private, durable outbox until it receives a successful response. Use the same work, registration, ID and exact payload on retry. A new capture returns `duplicate:false`. A repeat returns `duplicate:true` and the same memo ID and path. The receipt describes the initial save. Retrying cannot overwrite a later edit or change a review decision. A missing original needs inspection.

- A busy writer waits and retries lock acquisition for up to two seconds. On timeout, the CLI exits with a JSON error on stderr. MCP returns a tool error with a JSON text payload. If `code` is `TACTPIN_BUSY` and `retryable` is true, leave the request in the private outbox and retry after `retryAfterMs`. Do not remove the lock. Persistent failure needs a host alert and the original request kept for recovery.
- If a response is interrupted, send the same keyed request again through the original registration. Compare the receipt before removing it from the outbox. Inspect an unkeyed attempt before retrying.
- `CAPTURE_ID_CONFLICT` means the ID already identifies different text, topic or source. Resolve the conflict before sending anything else. Use a fresh ID only for a distinct observation.
- No lock timeout writes unverified input to the shared workspace. The sender remains responsible for holding its pending requests securely. Avoid putting memo text in notifications or logs.

## Check the folder

Run `weekly` as the owner with `{}` for all work, or with `{"work":"meetings"}`. This local report runs on demand. It installs no schedule and writes no files.

- `memos` provides IDs, paths and review status. Read the corresponding files locally. Pending or held items older than seven days deserve a second look.
- `issues` flags missing or edited memos, broken local links, overdue reviews, duplicate memo bodies, rules without checks, unchecked tasks and concerns found by the source audit. An incomplete link scan is reported explicitly.
- A possible contradiction means two statements have a matching topic in one work and different wording. Compare the evidence yourself before changing a rule. The check cannot detect every disagreement.
- `health` summarizes approvals, questions, task results and feedback per work. A blocked work needs its repeat failure reviewed before another handoff.

Structured imports include inbox entries in this list. Unchanged entries retain their review across an `update`. New or edited entries await review. To share material from an imported document, use the source review and `adopt` steps. The inbox keeps all source restrictions.

## Decide what to keep

Use `triage` with the exact memo ID returned by `weekly`. Review the preview and repeat the same request with its `confirm` value only after deciding.

```json
{"work":"meetings","memo":"memo-id","choice":"held"}
```

| Choice | Result |
| --- | --- |
| `held` | Wait for more evidence. |
| `reviewed` | Mark the item checked without opening a question. |
| `archive` | Close the item and keep its Markdown in place. |
| `propose` | Open or join a question with an explicit statement from a native memo. |

Editing a memo after preview invalidates that confirmation. Editing a reviewed file reopens the memo for review. Existing proposals and approved rules remain separate snapshots. Reconcile them explicitly if the evidence changes.

For a proposed lesson, supply the exact text the owner is considering. A topic may come from the memo. Supply a topic yourself if the file has none.

```json
{"work":"meetings","memo":"memo-id","choice":"propose","topic":"Order","text":"Put next steps first.","checks":{"startsWith":"Next steps"}}
```

After confirming, use the returned question and proposal IDs with `resolve`. Inspect the target work and the checks, then choose `keep`, `once` or `always`. Fetch `context` again to check what will reach a worker. For a recurring decision, try a fresh handoff and verify the actual output. Record owner feedback to include that outcome in the next review.
