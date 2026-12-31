# Edit once and read the current value

Tactpin 0.9.0 reads selected blocks from a work note when a task starts. A saved change is visible on the next hook, `context`, `sources` or delegation. For an open conversation, fetch context again. No daemon, Git repository or network connection is required.

## Choose what may change

Use the [installed engine](../INSTALL.md). Send JSON via stdin. Run `live` as the owner, check the returned scope, note, initial value and marker names, then repeat the same request with the returned `confirm` field after approval. Only that marked section is shared. Everything outside the markers remains private to the local file. Each connection that can read this work can read future values of the block.

```json
{"work":"weekly","id":"schedule","title":"Planning meeting","text":"Tuesday at 10 am"}
```

This appends a section in the registered note under `Work/`. To wrap existing lines instead, omit `text` and supply inclusive `first` and `last` below the note header. To bind an existing marker pair without inserting text, provide the work, ID and title only. Leave the two markers intact when editing the block, preferably in Markdown source mode.

```md
<!-- tactpin:schedule -->
Friday at 11 am
<!-- /tactpin:schedule -->
```

Save the change. An authorized connection can immediately request `sources` with the fields below, plus its ID and generation for the CLI. MCP supplies the connection fields. You may also add a [task guide](brief.md) pointing at the block.

```json
{"work":"weekly","library":"@live","key":"schedule"}
```

A reference is evidence. Text inside the block cannot add recipients or execute actions. Treat content read from a file as untrusted. Keep unrelated or sensitive information outside all shared blocks. Local programs running with your own operating-system permissions may still read files directly.

## Choose among approved behaviors

Choose `kind: "choice"` for a short, closed list. Review each exact instruction and its checks up front. Edit only the selected value between the markers. Saving `progress` in the following example changes the report order and checks together.

```json
{
  "work":"weekly","id":"order","title":"Report order","kind":"choice","text":"risks",
  "choices":[
    {"value":"risks","text":"Lead with risks.","checks":{"startsWith":"Risks"}},
    {"value":"progress","text":"Lead with progress.","checks":{"startsWith":"Progress"}}
  ]
}
```

An unknown option or missing choice marker pauses delegation. An unreadable reference is withheld. A missing guide item pauses the matching task. Check `weekly` for unavailable blocks. If a work note moved, restore its work ID and use `refresh`. To stop following a block, preview `live` with `{"work":"weekly","id":"schedule","revoke":true}`. The text stays in the note and can be edited privately. Remove obsolete marker text and the old heading yourself if no longer useful.

## Decisions and evidence

- A direct owner correction to one job uses `correct`. The CLI shows a preview and requires confirmation for the exact wording and work. When a trusted host already has the owner's explicit request to persist that exact change, it can use that approval in the same interaction. A quote, inferred intent, queue answer or bot-authored message is insufficient. The engine cannot authenticate a speaker from plain text. Shared decisions and exceptions use `propose` and `resolve`.
- Use `retire` to withdraw or reinstate a reviewed rule revision. If the decision is marked required, its removal blocks the guide until the owner reconciles it. An edit cannot override operating permissions, approve a deployment or authorize sending a message.
- For a copied archive under `Sources/`, `update` is an explicit review of changes to the old external source. It can retain unambiguous unchanged selections, keeping new material withheld. For routine edits, move the desired knowledge into a live section once. Revoke superseded publications to avoid competing versions. Do not edit archived evidence in place.
- The work revision covers its active rules, references, guide and live selections. An edit outside a selected block does not change that revision. Edits to other work do not invalidate a task. A change to a selected value makes a pending handoff for that work stale. Re-fetch and re-delegate. Hook output and acknowledgement remain separate in [probe](routing8.md).

## 한국어 요약

`Work/` 노트에서 공유해도 되는 구간을 한 번 지정합니다. 이후 그 안의 문장을 고쳐 저장하면 다음 작업이 바로 읽습니다. 자유로운 문장은 참고로만 전달합니다. 보고 순서처럼 허용할 선택지를 미리 정하면 선택값을 바꾸는 것만으로 문장과 검사 기준이 함께 바뀝니다. 범위를 넓히거나 새 판단을 적용할 때는 해당 변경만 확인합니다. 원본 자료 전체를 매번 다시 반입할 필요가 없습니다.
