# Edit a library after migration

Support and the help center use the same return policy. Select the return window once. A change from 14 to 30 days can reach both on their next read. Each team still has its own private notes.

## Choose a source of truth

You can keep using [external editions](../INSTALL.md) with `update` or convert a reviewed library once. Conversion puts working Markdown under `Shared/<library>/` in the private Tactpin folder. Start from `Start.md`. Open the whole folder in your editor. Keep `Sources/` intact for recovery. Preserve `.tactpin/` in backups. The downloaded package and the original external directory can be offline after verification.

1. Run the [migration review](../INSTALL.md) as the owner. Import the documents and check `audit` against the original. Review placement with `organize`. Select references with `publish`. Select instructions with `adopt` followed by `resolve`. Finish open source decisions and unused one-time exceptions first.
2. Use the installed engine. In the examples, replace the work, library, key, section and rule IDs with your own. Send each object to the indicated action. Every change first returns a preview. After checking the paths, wording and recipients, repeat the request with its `confirm` field. A changed preview needs a new decision.

```sh
printf '%s\n' '{"work":"desk","library":"prior","rulePolicy":"review"}' | node "$engine" make-editable
```

3. Review all eligible files and the sections going to each recipient. Reviewed decisions, procedures and reference pages can become working documents. Cases, candidates, private and archived pages stay in the archive. Overlapping selections must be identical or disjoint. Split partial overlaps before conversion. Text that needs masking must be resolved first. Some vault-relative wiki links in unselected navigation get their new folder prefix. Check link targets in your editor and with `lint`.
4. Run `documents` to find the working paths and any issues. Read back `context` and `sources` **as each receiving connection**. A local owner lookup can see the whole document. Confirm one complete handoff, verification, memo, weekly review and detached restore before retiring the outside folder.

```sh
printf '%s\n' '{"library":"prior"}' | node "$engine" documents
```

## Edit once

Leave the paired `<!-- tp-section … -->` comments in place. Edit between the comments in source mode. One section can be an instruction for one work and evidence for another. Text outside the selection remains local. Adding a paragraph above the selection does not change its recipients. Moving, removing or duplicating the markers can pause delivery. Protect the whole section including the markers.

| Selection | What happens on the next lookup |
|---|---|
| Reference only | The recipients see the new passage. |
| Instruction under `review` (default) | A change pauses the instruction and any reference to that section until reviewed with `revise`. |
| Instruction under `trusted` | A valid edit reaches the existing recipients without another import or confirmation. Choose this **at conversion** only if you trust every person and program that can write there. |
| Required guidance missing, malformed or retired | The affected work stops. Repair the file or review the instruction before delegating. |

A saved edit changes the work revision. An open conversation must fetch current context again. A prior handoff may become stale. The engine cannot identify who edited a Markdown file. Maintain filesystem access controls separately. Approving a rule grants no authority to take external action.

Put `폐기` or `Deprecated` on its own line immediately above a selection, put it on an enclosing heading, or use a frontmatter status. The check understands these explicit conventions, not arbitrary prose. Do not rely on strike-through alone or a comment below the selection. Inspect `documents` and `weekly` before resuming. A reference with a missing passage is withheld as a unit so it cannot silently change meaning.

## Review or undo one change

For `revise`, identify the section returned by `documents`. Omit `text` to review what is currently on disk. Include it for a direct correction. The preview binds the whole page, the current wording and its recipients.

```json
{"work":"desk","library":"prior","key":"0001","section":"s-example","text":"Returns are accepted within 30 days."}
```

- To undo, omit `text` and add `"undo":true`. This restores the most recently approved wording or the previous approved wording. Free edits in an editor do not create separate history entries. Keep private versioned backups.
- Literal checks tied to older wording stop grading a changed instruction. Review `review-checks` in `weekly`. Supply replacement `checks`, for example `{"includes":["30 days"]}`, when revising a section with one rule. The preview shows which checks remain.
- Use `retire` to withdraw the final instruction. A later edit alone cannot revive it. To explicitly restore a retired rule, add `"reactivate":"rule-id"` to `revise` after checking the current wording and recipients. The old archive history cannot bypass the new review.

## Change the audience

For `extend`, submit `{"work":"desk","library":"prior","key":"0001","target":"help"}` to record a related work. This grants no access. Use `share` to send **one** existing section to one additional work. You can do that directly without updating every placement.

```json
{"work":"desk","library":"prior","key":"0001","section":"s-example","mode":"reference","target":"help"}
```

Use `"mode":"rule"` and add `"rule":"rule-id"` for an active instruction. Inspect the selected text and current scope. Add `"remove":true` to withdraw the corresponding use. A reference and an instruction are separate uses. Withdraw all active uses before removing a related work.

## Select something new

Use owner `sources` with the library, key and owning work to see current Markdown without marker lines. Use **those** one-based line numbers for `mark`. The new selection must be distinct from existing ones. The example creates an instruction for a single work. For reference material set `mode` to `reference` and omit `topic`.

```json
{"work":"desk","library":"prior","key":"0001","first":8,"last":9,"mode":"rule","topic":"Return method","target":"support"}
```

Keep held material private. A changed page with line-based holds may need a separately reviewed summary. For an unheld candidate inside a converted library, review it locally and use `promote` with the owning work, library, key and a short `reason`. This creates an editable reference page with no recipients. Review any new section separately. New observations can also enter through the [inbox](inbox.md).

For a startup brief, configure a [task guide](brief.md). Check the printed reader in the intended profile and checkout. Use the [session check](brief.md#check-a-specific-session-before-handing-off-work) before delegating to a specific session. See [recovery](recovery.md) and [offline diagnostics](operations.md).
