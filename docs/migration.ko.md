# 개인 업무 위키에서 Tactpin으로 옮기기

이전할 때는 **복사 → 전달 기준 승인 → 봇 전환 → 기존 시작 플러그인 교체 → 확인** 순서로 진행합니다. 원본은 마지막 확인과 백업이 끝날 때까지 그대로 두세요. 명령은 현재 사용자의 개인 홈에서 실행됩니다. 아래는 예시이며 실제 업무 자료를 복사하기 전에 가상 폴더에서 먼저 확인하세요.

## 1. 준비

- 기존 위키, 개인 봇 폴더, 예약 작업과 호스트 설정을 백업합니다. 실제 이전 중에는 원본 편집과 예약 동기화를 잠시 중단하세요. Tactpin이 다른 프로그램을 중단하지는 않습니다.
- 0.4 사용자는 [연결 해제와 업그레이드](enrollment.md)부터 진행하세요. 기존 v0.4 훅을 모두 해제합니다. 예전 Node 경로가 사라졌다면 0.5 CLI가 정확히 일치하는 이전 훅을 해제할 수 있습니다. 변경된 훅은 수동 검토가 필요합니다.
- [한국어 설치 안내](../README.ko.md)대로 새 독립 업무를 만듭니다. 아래에서는 ID를 `weekly`로 가정합니다. Git이 없는 업무도 가능합니다.
- 폴더는 다른 사람이 쓰지 못하는 로컬 경로를 선택하세요. 기존 위키는 Git 안에 있어도 되지만 목적지인 노트 폴더는 Git 밖에 있어야 합니다. 클라우드나 공유 폴더에 원문을 복사해도 되는지 확인합니다.

## 2. 문서를 한 번만 복사하기

```sh
cli="$HOME/.local/share/tactpin/releases/0.5.0/cli.mjs"
old="/기존/업무위키"
bot="/기존/봇폴더"
code="/프로젝트/상위폴더"
node "$cli" migrate --space weekly --from "$old" --area shop --code-root "$code" --bot-home "$bot"
```

`--area shop`은 원본 `areas/shop.md`를 선택합니다. `areas/common.md`가 있다면 함께 사용합니다. 다른 공통 지도는 `--common 이름`, 공통 지도가 필요 없으면 `--common none`을 사용합니다. 업무 지도 파일 이름은 영문 소문자·숫자·하이픈으로 지정하세요.

미리보기의 원본·목적지·파일 목록과 제외 항목, 추가 검토 표시를 확인합니다. `--bot-home`과 `--code-root`는 이 단계에서는 경로 자리표시자에 쓸 값입니다. 봇에 스킬을 쓰거나 작업을 실행하지 않습니다. 검토한 범위만 복사하려면 같은 입력으로 다시 실행합니다. 각 단계의 TOKEN은 그 단계에서 받은 별개의 확인값입니다.

```sh
node "$cli" migrate --space weekly --from "$old" --area shop --code-root "$code" --bot-home "$bot" --apply --confirm TOKEN
```

| 원본 | 이전 결과 |
|---|---|
| README.md, areas, judgment, lessons, loops, inbox, evals의 일반 Markdown | 노트 폴더의 `knowledge/`에 상대 경로를 지켜 복사하고 내용 지문을 대조합니다. 이곳이 새 편집 원본입니다. |
| Git 이력, 숨김 폴더, 개인 프로필, 실행 큐, 첨부 파일과 다른 최상위 폴더 | 자동으로 복사하지 않습니다. 누락된 링크는 별도로 검토하세요. |
| 기존의 린트 도구가 필요한 경우 | 첫 복사의 양쪽 명령에 `--include-tools`를 명시해야만 tools 아래의 lint.mjs, context.mjs, usage.mjs, config.json을 선별합니다. 코드를 직접 검토하세요. 복사한 코드는 실행하지 않습니다. |

파일 하나는 최대 512 KiB, 합계 64 MiB와 5,000개 이내입니다. 심볼릭 링크, 하드 링크, 중첩 Git 저장소와 일부 인증 정보 형식은 거절합니다. 자동 판별에는 한계가 있습니다. 비밀값은 원본 복사 전에 별도로 점검하세요. 개인 config.local.json은 가져오지 않습니다. 도구를 선택했고 config.json이 있으면 직접 입력한 봇과 코드 경로만 별도 로컬 설정으로 생성합니다.

다른 업무 ID에도 같은 문서 모음을 사용하려면 새 업무를 `init`으로 만든 뒤 `migrate --space support --area support`처럼 `--from`을 생략하고 미리보기와 승인을 반복하세요. 원본에서 다시 덮어쓰거나 양방향 동기화하지 않습니다. 새 원본의 공통 기준을 바꿨다면 관련 업무별로 검토하고 승인해야 합니다.

## 3. 실제 전달할 줄 확인하기

```sh
node "$cli" status --space weekly
node "$cli" review-map --space weekly
```

전달량이 크면 전체 원문은 유지하고 필요한 부분만 고릅니다. 줄 번호는 1부터 시작하며 가져온 지도 맨 앞의 YAML 머리말은 제외합니다. 각 파일에 실제로 존재하는 범위를 지정합니다. 아래는 공통 1~2행, 업무 지도 1행과 기존 업무 노트 전체를 사용합니다.

```sh
node "$cli" review-map --space weekly --common-lines 1-2 --lines 1
node "$cli" review-map --space weekly --common-lines 1-2 --lines 1 --confirm TOKEN
node "$cli" context --space weekly
```

`--note-lines`는 `areas/weekly.md`의 추가 메모에 적용됩니다. 각 범위에서 `none`으로 해당 부분을 뺄 수 있습니다. 위치 표시는 `{{BRAIN}}`과 `{{BRAIN_NAME}}`이 새 knowledge 폴더를, `{{HOME}}`은 설치 홈을, `{{BOT_HOME}}`과 `{{CODE}}`는 직접 지정한 경로를 가리킵니다. 검토 명령에도 `--bot-home`과 `--code-root`로 변경값을 지정할 수 있습니다. 실제 경로가 전달될 수 있으므로 outgoing과 바이트 수를 확인한 뒤 승인하세요. 헤더와 활성 기준을 합한 한도는 3,000바이트입니다.

## 4. 봇이 업무를 맡는 방법 고르기

**Git 프로젝트를 연결한다면** [설치 안내](../INSTALL.md)의 `setup --mode existing-bot`과 같은 업무 ID를 사용하세요. 현재 지도 플러그인과 병행할 동안에는 `--delivery manual`로 먼저 시험합니다. 실제 작업에서는 지워지지 않을 정본 폴더에서 처음 연결하세요. 아래 명령에서 `--space weekly` 대신 `--project "$project" --agent claude`를 사용합니다.

**Git이 없는 업무라면** 아래 명령으로 기존 봇에 전용 스킬을 하나 추가할 수 있습니다.

```sh
node "$cli" transition --space weekly --bot-home "$bot"
node "$cli" transition --space weekly --bot-home "$bot" --apply --confirm TOKEN
```

**봇 문서의 이전 경로까지 바꾼다면** 위 두 명령에 모두 `--from "$old" --retarget`을 추가합니다. 이미 전환했다면 먼저 아래 복구를 실행합니다. Git 프로젝트에 연결한 봇은 이 옵션이 있어야 경로 전환을 실행할 수 있습니다. 이 단계는 범위를 승인한 경우에만 실행합니다.

- SOUL.md와 skills 아래 Markdown에서 원래 절대 경로를 새 경로로 교체합니다. 실행 스크립트, 계정, 일정과 메모리는 바꾸지 않습니다. 수정할 파일 목록·백업 위치와 경고를 확인하세요.
- `warnings`에 남은 도구·코드 참조는 따로 정리해야 합니다. 기존 자동화, 플러그인, 별도 프로필과 상대 경로가 모두 점검되는 것은 아닙니다. 옮긴 문서에 적힌 과거 지시를 실행 권한으로 취급하지 마세요.
- 질문함은 [별도 연결 승인](interviews.md)이 필요합니다. 기존 봇이 질문 발송과 최종 종료를 담당합니다. 정기 업무 직전에 승인된 동기화 명령을 실행하고 답변이 들어오면 다시 동기화합니다. `conflicts`, `needsReview`, `pendingClose`를 확인합니다. Tactpin 자체가 예약과 메시지 발송을 시작하지 않습니다.
- 질문이 서로 다르면 자동으로 해결하지 않습니다. 최신 답변을 확인하고 필요한 경우 기준을 철회한 다음 올바른 제안을 다시 검토하세요. 충돌 링크를 정리할 때는 `interview --ack-conflict ITEM`으로 변경 범위를 확인한 뒤 같은 명령에 `--apply --confirm TOKEN`을 붙입니다.

## 5. 전환 확인과 복원

새 대화에서 기존 봇이 스킬의 명령으로 올바른 업무 ID와 기준을 읽는지 확인하고 가상 위임을 한 건 검증합니다. 수동 전달은 매번 명시적으로 기준을 조회합니다. 자동 전달은 기존 공급자를 사용자가 끄거나 대상에서 제외한 뒤에만 활성화하세요. 수동 Git 연결을 먼저 해제하고 자동 방식으로 다시 연결합니다. 이전 시작 훅과 새 시작 훅을 동시에 켜지 마세요.

경로 변경을 되돌리려면 동기화 실행을 중단하고 변경 때와 같은 대상에 다음 명령을 사용합니다. 원래 경로가 유효한지 먼저 확인하세요.

```sh
node "$cli" transition --space weekly --bot-home "$bot" --restore
node "$cli" transition --space weekly --bot-home "$bot" --restore --apply --confirm TOKEN
```

복구는 기록된 파일이 전환 직후와 같을 때만 이루어집니다. 이후 직접 편집한 파일이 있으면 변경을 거부하므로 백업과 수동 대조하세요. 독립 업무의 봇 연결은 복원 후에 Git으로 바꿀 수 있습니다. 마지막 Git 연결을 해제하면 같은 ID로 다시 독립 업무를 사용할 수 있습니다. 이전 위치의 저장소가 없어진 경우에는 [복구 안내](enrollment.md)를 따르세요.
