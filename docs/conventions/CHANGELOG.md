# Convention changelog and routing (self-improvement)

This file records shared project conventions.
Use si-init, si-improve and si-archive through the active runtime's installed skills.
Runtime invocation and loading instructions belong in its own entry document.

<!-- si-schema: v1 -->
<!-- si-codex-template: v0.5.1 -->

One unit of work = one log body containing N improvements. One improvement = one index
entry. Both are newest first. Log bodies contain trigger/evidence, change, destination,
verification and commit/PR. The rule text remains in its canonical document.

## §routing

| Layer | Actual location | Consumer / loading | Budget |
| --- | --- | --- | --- |
| Tools | tools/verify.mjs and test/ | Shared / execution | — |
| Shared conventions and task docs | docs/ | Both / explicit Read | 400 lines suggested |
| Codex root instructions | AGENTS.md | Codex / instruction chain | 200 lines |
| Codex scoped instructions | none (create a directory AGENTS.md when needed) | Codex / directory scope | 150 lines |
| Claude instructions | CLAUDE.md | Claude / its own loading rules | 200 root / 150 scoped |
| Archive | docs/conventions/archive/ | Both / explicit historical lookup | — |

## §budgets and rotation

Measure the routed instruction docs before adding rules. Keep at most 15 actual work
blocks in §log. Count with si-archive's fence-aware procedure (this section only. Headings
inside code fences do not count). On overflow,
si-archive moves the oldest bodies to the registered archive's CHANGELOG-ARCHIVE.md. If the
archive is none, propose a destination before moving records. The full index and migration
history stay here. Existing project budgets can override these defaults.

## §migration table

| Date | Original location | New location | Reason |
| --- | --- | --- | --- |

## §index

| Date | What bit you (one line, ≤120 chars) | Landed |
| --- | --- | --- |
| 2026-12-31 | Match onboarding instructions to the exact engine release | test/stdio.test.mjs |
| 2026-12-31 | Validate a release against a single immutable tree | tools/verify.mjs · AGENTS.md |

## §log

### 2026-12-31 — Onboarding version checks

- Both skill entry points and both installation guides said 0.6 despite different device schemas in 0.6.0 and 0.6.1. During the 0.7 change the engine and these four headings could drift independently.
- Extended the plugin manifest test in test/stdio.test.mjs to check the first heading in each shipped skill and both installation guides against the engine release.
- The four earlier headings fail the exact match. Check the new ones with `node --test test/stdio.test.mjs`. Older recovery instructions and public website downloads remain independent.
- Included in the 0.7.0 working tree.

### 2026-12-31 — Isolated release checks

- Concurrent source edits during host and onboarding tests produced a runtime mismatch in installation checks. The same tests passed on a fixed copy.
- Added a Git tree runner with a disposable home and an explicit tree identifier in tools/verify.mjs. AGENTS.md points to it.
- Verify by running the helper against the reviewed candidate and comparing its tree ID with the committed release.
- Included in the 0.5.0 working tree.
