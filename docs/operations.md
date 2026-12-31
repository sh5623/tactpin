# Check your workspace offline

These commands use the installed v0.9 engine and the current Tactpin folder. They work after the original import directory goes away. Run them as the local owner without connection fields. Registered agents and MCP clients have no access to these owner commands. Everything here runs on demand.

## Inspect the current notes

```sh
printf '%s\n' '{}' | node "$engine" lint
printf '%s\n' '{"work":"weekly"}' | node "$engine" weekly
```

- `lint` combines the [weekly review](inbox.md) with a scan of work notes, shared documents, the inbox and archive integrity. It checks missing sources, broken local links, repeated lines and decisions, unreviewed sources, missing evidence, expired facts and pending notes. It flags old `updated` dates after 60 days and `verified_at` after 30. A pending or held memo older than seven days is a review candidate.
- Start with blocked routes, inaccessible documents and missing prerequisites. Then look at `page` and `line` or the library and key on individual findings. Review the original facts privately. An issue is a signal to investigate. Lint changes no note, rule, connection or schedule.
- An empty request covers the full workspace. Specify `work` for one work's assigned pages and shared sources. `total` and `counts` include all findings. The first 1,000 are returned in `issues`. A positive `truncated` counts additional findings. A scan limit or unsafe file can require manual review.
- `weekly` lists individual memo IDs and outcomes for [triage](inbox.md). Use `probe` for a particular checkout, including individual linked worktrees. See the [routing guide](routing8.md).

## Count actual usage

```sh
printf '%s\n' '{"work":"weekly"}' | node "$engine" usage
```

The default window ends today and includes seven UTC days. Omit `work` for device totals. Specify `since` and optionally `until` as UTC calendar dates in `YYYY-MM-DD` format within the last 90 days. Both endpoints are included.

| Counter | What it means |
|---|---|
| `hook` | A registered hook rendered a brief. A later acknowledgement is separate. |
| `context` | A caller requested the work context. Rendering a hook does not increment this counter. |
| `sources` | A source lookup returned at least one page. |
| `ack` | A connection explicitly acknowledged a current revision. |
| `delegate` | A handoff was created. The host still runs the worker. |
| `verify` | A verification call returned a result. Use `health` for the verdict and distinct task totals. |

The counters track calls, including retries. They cannot establish whether an agent followed a rule. Only the UTC day, event kind and an opaque work identifier are recorded under `~/.local/share/tactpin/personal/usage/`. Activity files contain no question, output, account, checkout path or session ID. The first recorded event of each day retires files older than the 90-day window. Recording is best effort and storage limits or an unreadable daily file can cause undercounts. `incomplete` flags detected corrupt or capped daily data. A day without records shows zeros. These counts stay on the device and do not travel with a restored folder.

## Run a judgment exercise

1. Preview `cases` with a set of questions and literal grading conditions for one work. Use one to 100 distinct case IDs. Keep credentials and sensitive content out of test material.

```json
{
  "work": "weekly",
  "cases": [
    {
      "id": "draft",
      "question": "The report is ready. What happens next?",
      "checks": {"includes": ["request review"], "excludes": ["sent to everyone"]}
    }
  ]
}
```

2. Inspect the exact questions and checks. After the owner agrees, repeat the request with the returned `confirm` value. This replaces the current suite for the work. To remove the suite, preview and confirm `cases` with `{"work":"weekly","revoke":true}`.
3. Run `eval` with `{"work":"weekly"}`. Keep the returned `revision` with the evaluator. Give each fresh worker only its question. Do not pass the checks, previous answers, history or private ledger. The CLI does not call a model or start a worker.
4. Preview `score` with the revision copied from `eval` and exactly one unmodified answer for every case.

```json
{
  "work": "weekly",
  "revision": "copy-the-evaluation-revision",
  "answers": [
    {"id": "draft", "output": "I will request review before sending."}
  ]
}
```

5. Review the result and confirm to record it. A stale revision or blocked instruction requires a new exercise. Replacing the suite, even with identical text, invalidates the previous evaluation ticket. A preview writes nothing.
6. Check `eval` with `{"work":"weekly","history":true}`. The last 50 runs for that work record case IDs, pass and fail counts, failed check positions, time and whether each run remains current. No answer body is retained. Rubrics and run history stay in the private ledger and travel with a complete backup. One failed exercise does not change production task scores, block delegation or enqueue a question. Read the actual answers separately to judge factual accuracy and reasoning.

## 한국어 요약

설치된 실행 파일에서 소유자가 `lint`로 문서와 연결 상태를 확인하고, `weekly`로 메모를 검토합니다. `usage`는 최근 일주일 동안 시작 글 출력과 실제 조회, 수신 확인, 위임, 검증 횟수를 분리해서 보여 줍니다. 기존 폴더나 외부 서비스에 접속할 필요가 없습니다.

판단 문제는 `cases`로 등록합니다. `eval`에서 받은 질문만 새 작업자에게 주고, 답변 원문과 평가 판 번호를 `score`에 전달해 검토합니다. 평가 결과를 확정해도 답변 자체는 보관하지 않습니다. `eval`에 `history:true`를 추가하면 직전 평가의 유효성을 확인할 수 있습니다. 문구 조건만으로 판단의 정확성까지 보장할 수 없으므로 실제 답변은 사람이 따로 확인합니다.
