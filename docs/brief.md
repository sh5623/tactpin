# Startup guidance and task navigation

A session should know what to check before acting and how to retrieve the right evidence. A work guide can name an approved source by a short title and connect it to a task. A requirement that should stop an action belongs directly in the brief.

## Choose the content

- A **required condition** states a prerequisite. For example, confirm whether a shared screen already exists before proposing a new one. A condition does not authorize an action. Use host controls for execution permissions.
- A **required rule** keeps an existing active rule in the brief when space is tight. The rule keeps its original checks, expiry and scope. A one-time exception or provisional answer cannot displace it.
- A **task entry** gives a task, a reader-facing title and one destination. The destination must already be available for this work. Adding an entry cannot publish a passage or enroll another recipient.

## Preview and confirm

Use the [installed CLI](../INSTALL.md) as the local owner. For an imported document, publish just the needed passages to the chosen work. For changing evidence, register a live block in that work's note. Read the current context first and use the actual source keys, live IDs and rule IDs from the installation.

For the following example, work `reports` already has a publication from library `manual`, key `0003`, and a live block named `schedule`. Save this request locally and preview it with `node "$engine" guide < guide.json`.

```json
{
  "work": "reports",
  "required": [
    "If two records disagree, preserve both statuses and the time each was checked. Mark unknown times explicitly."
  ],
  "items": [
    {"task":"Weekly report","title":"Writing guide","library":"manual","key":"0003"},
    {"task":"Plan a meeting","title":"Current schedule","live":"schedule"}
  ]
}
```

Include `requiredRules` as an array of current rule IDs if needed. A guide allows 32 short conditions, 64 linked required rules and 64 navigation entries. Use short, single-line public aliases for this work. Never paste personal file paths, credentials or hidden excerpts into the guide.

Review the previous guide, intended replacements and selected rules. After approval, repeat the same request with the returned `confirm` field. Each update replaces the guide for that work in full. Leaving out a previous condition or entry removes it. To remove the entire guide, preview `{"work":"reports","revoke":true}` and review the effect. Removing a guide leaves its underlying rules, published evidence and live blocks in place.

## Use it from an agent

The guide accompanies `context`, the startup message and the handoff. Before a matching task, use `tactpin_sources` on a connection scoped to this work. These are the corresponding inputs for the example.

```json
{"work":"reports","library":"manual","key":"0003"}
```

```json
{"work":"reports","library":"@live","key":"schedule"}
```

For CLI delivery, use `sources` and include the connection's registered `by` and `generation` on stdin. Respect the selected profile and checkout. Never substitute an owner command or another task's connection. Reading a document alone does not prove the worker followed it. Verify the answer against the actual prerequisite.

When a referenced source is withdrawn, the task displays a pause notice. Its old title and destination disappear. If an essential linked rule expires or is retired, check the rule or revise the guide before delegating again. Guide changes alter the work revision, so retrieve fresh context before reusing a handoff.

## Check the byte budget

The startup limit is 3,000 UTF-8 bytes including the work and revision. A brief keeps complete conditions and required rules first. It can shorten the map to task names and keys. The omitted title count covers these shortened entries. Omitted tasks count whole missing rows. It reports omissions and tells the worker to read `tactpin_context` or the connected CLI's `context` before continuing. An oversized prerequisite produces an explicit stop notice. Never infer permission from text that is missing.

As owner, preview the effective delivery with `probe` using the registered hook connection ID and checkout directory.

```json
{"id":"coding","cwd":"/absolute/registered/project"}
```

Inspect the work's `brief` diagnostics. Compare `bytes` with `fullBytes`, check `remaining`, omitted counts and missing items, and review any `blocked` result. Test with a fresh session. Compare the version in its received header with the current work revision. A recorded emission alone does not establish receipt.

## 한국어로 사용하기

업무별로 먼저 확인할 조건과 참고 자료의 이름을 지정합니다. 참고 자료를 읽어도 놓치면 안 되는 선행 조건은 `required`에 직접 쓰거나 이미 승인한 규칙 ID를 `requiredRules`에 넣으세요. 해당 업무에 발행한 자료와 연동한 메모만 연결할 수 있습니다.

```json
{
  "work": "reports",
  "required": ["두 기록이 다르면 차이와 확인한 시각을 적는다. 확인하지 못한 시각은 미확인으로 남긴다."],
  "items": [
    {"task":"주간 보고","title":"보고서 작성법","library":"manual","key":"0003"},
    {"task":"회의 준비","title":"현재 일정","live":"schedule"}
  ]
}
```

소유자가 `guide`로 미리 본 뒤 확정하면 해당 업무의 기존 목차와 필수 조건 전체가 교체됩니다. 자료가 사라진 작업은 확인할 때까지 보류하세요. 시작 글에서 생략한 항목이 있으면 `tactpin_context`나 연결된 CLI의 `context`로 전체를 먼저 읽으세요. 한국어도 UTF-8 바이트로 측정합니다.
