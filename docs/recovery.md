# Recover an interrupted save

Tactpin 0.9.0 uses one private writer lock and a short-lived commit journal per device. This is designed for concurrent local CLI and MCP processes on a single Mac or Linux machine. Keep the work folder and device registration on local filesystems with private permissions and atomic rename support. The device directory must also support hard links.

## After a process exits unexpectedly

1. Run `status` with the installed version and the same home, or retry the capture through its original connection. Tactpin checks whether a known writer is gone, finishes a published local commit if needed, and verifies the active ledger. No service needs to run in the background.
2. If you did not receive the capture receipt, submit the **same** payload with the original `requestId`, work, connection and generation. Keep that request until the receipt arrives. A successful replay returns the original memo ID and path. If the process died before publishing the journal, the retry creates the first copy. A request without an ID cannot be deduplicated.
3. Check `weekly` for the memo. A status check can finish a save already in progress, but it cannot recreate input that never reached the commit journal.
4. For a busy response, keep the same ID and content and respect `retryAfterMs`. A writer that is still running, a process ID whose liveness cannot be established, or a legacy lock with no owner record blocks takeover. A long delay alone never authorizes deletion.

The engine never repeats external actions. If an interrupted operation also involved a host setting, a queue, a connector or an external action, inspect its actual state before attempting it again. For an interrupted installation or an edit to multiple documents, compare local files with your original private backup. The recovery journal covers the ledger and registration for every update and the memo file for `capture`. Changes to other files made before the journal was published may need separate review.

## When recovery pauses

A conflict means a target no longer matches either the recorded previous version or the prepared result, or the journal cannot be validated. Keep the work folder, including `.tactpin/`, and a separate private backup of the device directory `~/.local/share/tactpin/personal/`. Keep the journal with it. Never publish these files. Avoid manually clearing locks or replacing the ledger to force a mismatch through.

Check for a running writer and compare the changed files against a trusted backup. Resolve any conflicting edit before retrying. If a device cannot be reconciled, use a trusted, complete workspace backup on a clean profile and follow the [restore procedure](../INSTALL.md#import-recovery-and-removal). Restoring a copy resets device grants. Do not run the old and new registrations against the same folder.

## Commit boundaries

- A complete owner record is linked into the lock slot atomically. Only a recognized, inaccessible-to-others record for a process the system reports as gone can be removed automatically. A guard specific to that old record serializes competing recovery attempts. A recovery process can itself be interrupted and retried.
- For a capture, Tactpin prepares the memo and its receipt together. It publishes a private journal before creating the visible Markdown file. The journal also binds the previous and intended ledger and registration. Before publication no memo exists. Afterwards, the next open can finish the same write in place.
- Each local target is checked and replaced through a private temporary file. A matching completed target is left alone. A mismatched target stops the commit. The journal is removed only after the memo, ledger and registration have been published.
- The journal can temporarily contain private text and local registrations. It belongs only to the current device. Budget free disk space for the extra temporary copies. This protocol handles process termination. It does not promise hardware-failure recovery, protection from a program acting as the same user, or distributed locking across machines.

## Reproduce the interruption test

Run the following in a reviewed source checkout with the test directory. The test creates a temporary home and sends SIGKILL only to disposable subprocesses it started. It checks the state after the same request is retried at each boundary.

```sh
TACTPIN_RECOVERY_STRESS=1 node --test test/recovery9.test.mjs
```

The longer exercise uses one installed test profile for 90 interruptions. It checks for exactly one receipt and file per request, an intact ledger and registration, and no residual writer or recovery lock.

## 한국어 요약

메모를 저장하는 도중 강제 종료되면 같은 기기에서 기존 실행 파일로 `status`를 호출하거나 같은 요청을 다시 보내세요. 이미 쓰기 단계에 들어간 메모는 자동 복구합니다. 응답을 받지 못했다면 처음 사용한 업무·연결·세대·`requestId`와 본문을 유지해 재시도하세요. 잠금이 오래되었다는 이유로 지우지 마세요. 쓰기 도중 다른 편집이 감지되면 기존 파일과 비공개 복구 기록을 보존하고 대조해야 합니다. 실제 알림, 예약, 연결 변경은 자동 재실행하지 않습니다.
