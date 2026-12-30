<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/lockup-dark.svg">
    <img src="brand/lockup.svg" width="352" alt="Tactpin">
  </picture>
</p>

# 한 번 알려 준 기준을 다음 답변에서 확인하세요

Tactpin 0.5는 내 컴퓨터의 폴더에 업무 노트를 보관합니다. 다음에도 적용할 문장과 검사 조건을 직접 고르면 Claude Code나 Codex CLI에 일을 맡긴 뒤 실제 답변이 기준을 지켰는지 확인할 수 있습니다.

[English](README.md) · [설치와 해제](INSTALL.md) · [지식 이전과 복구](docs/migration.ko.md) · [첫 위임](docs/delegation.md) · [저장 구조](docs/architecture.md)

## 한 번 고친 보고서, 다음에는 어떻게 될까요?

검색 지연 6건과 주문 실패 1건이 발생했습니다. 에이전트가 건수 순서로 보고하자 이렇게 피드백합니다.

> 건수가 적어도 주문 실패를 먼저 보고해 줘.

| 선택 | 다음 보고 | 그다음 보고 |
|---|---|---|
| 이 업무에 계속 | 주문 실패부터 | 주문 실패부터 |
| 다음 한 번만 | 주문 실패부터 | 원래 순서 |
| 저장 안 함 | 원래 순서 | 원래 순서 |

다운로드한 Tactpin 폴더에서 아래 명령을 실행하면 차이를 볼 수 있습니다. 예시 응답으로 실제 검토·검사 코드를 실행합니다. 첫 번째 명령에서는 순서를 뒤집은 답변도 검사합니다. 종료하면 임시 데이터를 정리합니다.

```sh
node src/cli.mjs try --lang ko
node src/cli.mjs try --lang ko --scope once
node src/cli.mjs try --lang ko --scope reject
```

## 에이전트에 한 줄 보내기

어느 폴더에서든 로컬 에이전트에게 요청할 수 있습니다.

> 첨부한 Tactpin 0.5.0 패키지를 사용해 줘. 먼저 `node src/cli.mjs --help`로 버전을 확인하고, INSTALL.md를 읽고 교정 예시를 먼저 보여 줘. 내 업무 폴더를 만들기 전에 변경 내용을 확인해 주고, 첫 업무 기준을 같이 시험해 보자.

공개 저장소 주소로 요청할 때는 [태그 목록](https://github.com/sh5623/tactpin/tags)에 원하는 버전이 있는지 먼저 확인하세요. ZIP이 있다면 압축을 푼 폴더를 지정하면 됩니다. 이미 작업 중인 프로젝트가 있다면 **“이 프로젝트에 바로 연결해 줘”**라고 덧붙이세요. [에이전트용 스킬](SKILL.md)과 [수동 설치](INSTALL.md)는 같은 프로그램을 사용합니다.

### 터미널에서 직접 시작하기

macOS, Linux, WSL에서 Node.js 20 이상이 필요합니다. 저장소를 ZIP으로 내려받아 압축을 풀고 최상위 폴더에서 실행하세요. Git 저장소를 연결할 때는 Git 2.36 이상이 필요합니다.

```sh
node src/cli.mjs onboard --interactive --lang ko
```

1. **예시로 교정 체험하기** — 한 번만 반영했을 때와 계속 반영했을 때를 비교합니다.
2. **개인 업무 폴더 만들기** — Git 없이 업무 ID와 첫 기준을 정합니다. 기본 ID는 `desk`입니다.
3. **내 프로젝트에 적용하기** — 기존 Git 프로젝트에 직접 연결합니다. 2번에서 사용한 ID를 입력하면 기존 기준과 검사 이력이 이어집니다.

업무 이름은 “배송 보고”처럼 한글로 쓸 수 있습니다. 명령에서 쓰는 ID는 `weekly`처럼 영문 소문자·숫자·하이픈을 사용합니다. 기본 폴더가 이미 사용 중이면 다른 저장 경로를 제안합니다. `:cancel`을 입력하면 중간에도 종료할 수 있습니다.

적용할 파일과 기준을 확인하고 `APPLY`를 입력하세요. 확인 단계에서 Enter만 누르면 취소됩니다.

### 대화형 입력 없이 시작하기

다음 예시는 Git 프로젝트, 개인 봇, 모델 호출 없이 실행할 수 있습니다. 미리보기에서 경로·업무 이름·적용 범위·기준을 확인하고, 동의할 때만 `TOKEN`을 그 결과의 `confirm` 값으로 바꾸세요. 두 명령에서 같은 문장을 사용합니다. 실제 업무 문장은 셸 이력에 남기지 말고 에이전트의 표준 입력으로 전달하세요.

```sh
printf '%s\n' '요약은 한 줄로 쓴다.' | node src/cli.mjs init --id weekly --title "배송 보고" --lang ko --rule-stdin
printf '%s\n' '요약은 한 줄로 쓴다.' | node src/cli.mjs init --id weekly --title "배송 보고" --lang ko --rule-stdin --apply --confirm TOKEN
cli="$HOME/.local/share/tactpin/releases/0.5.0/cli.mjs"
node "$cli" context --space weekly
node "$cli" status --space weekly
```

`basePreference: approved`면 기본 기준이 적용됐습니다. `additionalApproved`와 `applied`는 그 외에 승인된 판단·사실의 개수입니다. 기본 기준 한 줄만 있다면 이 숫자는 0입니다.

### 주문 보고에서만 순서 검사하기

에이전트에게 “주문 보고에서만 주문 실패가 검색 지연보다 먼저인지도 확인해 줘”라고 요청하세요. 아래 예시는 `orders` 유형에 문장과 검사 조건을 함께 묶습니다. 먼저 저장될 문구와 범위를 검토하고, 계속 반영하기로 했다면 두 번째 명령에 **이번 확인값**을 넣습니다.

```sh
example='{"workflow":"orders","topic":"보고 순서","text":"주문 실패를 검색 지연보다 먼저 적는다.","checks":{"before":[["주문 실패","검색 지연"]]}}'
printf '%s\n' "$example" | node "$cli" teach --space weekly
printf '%s\n' "$example" | node "$cli" teach --space weekly --apply --confirm TOKEN
node "$cli" context --space weekly
node "$cli" context --space weekly --workflow orders
printf '%s\n' '{"workflow":"orders","task":"검색 지연 7건과 주문 실패 2건을 요약해 주세요."}' | node "$cli" delegate --space weekly
```

`prompt`만 새 작업자에게 전달한 뒤 답변 원문을 `node "$cli" verify --space weekly --task TASK_ID`의 표준 입력으로 보냅니다. 한 번만 적용하려면 두 `teach` 명령 모두에 `--choice once`를 넣고 다음 위임의 JSON에 `"once":"발급된 ID"`를 추가하세요. 다른 업무는 독립적으로 검사 조건을 정합니다.

## 내 업무 폴더 열기

Finder, Orca, Obsidian이나 Markdown 편집기에서 설치 결과의 **`notes.directory`**(기본 `~/Tactpin`) 폴더를 열고 **`Start.md`**부터 읽으세요. 전용 플러그인은 필요 없습니다. 기존 보관함을 쓴다면 첫 설치 때 `--folder`로 보관함 안에 만들 전용 하위 폴더의 절대 경로를 지정하세요.

```text
Tactpin/
├── Start.md          업무별 노트와 검토 문서로 이동
├── areas/desk.md     내가 쓰는 기준과 긴 업무 문서
├── inbox/Notes.md    아직 결정하지 않은 생각과 질문
└── review/
    ├── desk.md       이 업무에 실제로 적용 중인 기준과 요약
    ├── judgment/     판단 기준과 일회성 예외, 철회 이력
    ├── lessons/      근거를 확인한 사실
    ├── loops/        검토할 질문과 봇 답변 도착 여부
    └── evals/        위임 결과와 검사 기록
```

직접 쓰는 곳은 `areas/`와 `inbox/`입니다. 검토 문서와 시작 문서는 기록에서 생성됩니다. 생성 문서를 직접 고치면 다음 갱신에서 편집본을 유지하고 충돌을 알려 줍니다.

### 긴 자료는 남기고 필요한 줄만 전달하기

위에서 만든 `weekly`의 `areas/weekly.md`에는 첫 줄의 제목과 두 번째 줄의 기준이 있습니다. 두 줄만 전달하려면 아래처럼 미리 보세요. 빈 업무로 시작했다면 먼저 기준을 적고 실제 존재하는 줄 번호를 고릅니다.

```sh
cli="$HOME/.local/share/tactpin/releases/0.5.0/cli.mjs"
node "$cli" review-map --space weekly --lines 1-2
```

에이전트가 받을 문장과 사용량을 살펴보세요. 반영하려면 같은 명령에 `--confirm`과 미리보기의 확인값을 추가합니다. 긴 노트는 최대 512 KiB까지 보관하고 실제 전달량은 헤더·승인한 기준을 포함해 3,000바이트 이내로 제한합니다. 편집 중에는 마지막 승인본이 유지됩니다. 검토 후에는 새 세션에서 적용 여부를 확인하세요.

## 봇과 도구는 어떻게 연결하나요?

| 상황 | 선택과 결과 |
|---|---|
| 업무 노트만 먼저 쓰고 싶어요 | 독립 업무에서 `context --space desk`로 기준을 확인하고 필요할 때 에이전트에 전달합니다. 훅을 설치하지 않습니다. |
| 이미 쓰는 봇이 있어요 | **기존 봇에 스킬 1개 추가**를 고릅니다. 봇의 역할·기억·기존 스킬과 일정은 유지합니다. |
| 일을 맡길 봇이 필요해요 | **새 봇용 로컬 작업 폴더 만들기**를 고르고 생성된 폴더를 사용 중인 앱에서 엽니다. 외부 계정은 생성하지 않습니다. |
| 코딩 도구와 직접 일해요 | **Claude Code 또는 Codex CLI만 연결**을 고릅니다. 봇 파일은 바꾸지 않습니다. |

이미 업무 지도를 넣어 주는 플러그인이 있다면 `--delivery manual`로 [수동 전달](docs/routing.md)을 선택하세요. 자동 전달은 알려진 충돌을 확인하고, 설치 후 새 충돌을 발견하면 Tactpin의 자동 주입을 중단합니다. 다른 도구의 훅을 임의로 바꾸지 않습니다.

기존 봇의 [인터뷰 큐 연결](docs/interviews.md)은 별도 승인 후 사용합니다. 기존 일정에서 동기화 명령을 호출하거나 `interview --watch`를 실행할 수 있습니다. 받은 답변은 재검토하고 승인한 뒤에만 업무 기준으로 적용합니다.

## 쓰던 업무 위키에서 옮기기

[한국어 이전 가이드](docs/migration.ko.md)를 따라 원본을 보존한 채 Markdown과 공통·업무별 지도를 복사합니다. 새 원본은 업무 폴더의 `knowledge/`입니다. 첫 복사, 실제 적용할 줄, 봇 연결과 기존 경로 변경, 질문함 동기화는 따로 승인합니다. Git이 없는 독립 업무에도 `transition`으로 기존 봇을 연결할 수 있습니다.

마지막 Git 연결을 해제하면 같은 ID가 독립 업무로 돌아옵니다. 저장소가 없어졌을 때는 [복구 절차](docs/enrollment.md)에 따라 `init --recover --id weekly`로 변경 내용을 확인합니다. 적용하기 전에 기존 훅과 일정을 확인하세요.

## 어떤 폴더를 남겨야 하나요?

- **`~/Tactpin/`** — 내가 쓰고 읽는 업무 노트입니다. 공유·동기화 설정을 먼저 확인하세요.
- **`~/.tactpin/`** — 승인본, 제안과 검사 기록, 연결 정보와 백업입니다. 노트와 함께 별도로 보관하세요.
- **`~/.local/share/tactpin/releases/0.5.0/`** — 설치한 프로그램입니다. 사용하는 동안 유지하세요.
- **처음 내려받은 소스** — 설치 후 삭제해도 됩니다. 기존 문서와 도구를 사용 중이라면 이전 결과와 백업을 확인하기 전까지 원본을 유지하세요.

모델 제공자와 로그에 기준이 전달될 수 있습니다. 비밀값과 실행 권한은 저장하지 마세요. 문구·순서 검사는 지정한 조건만 확인합니다. 사실관계와 실행 결과는 근거를 따로 확인해야 합니다.

[업그레이드와 복구](docs/architecture.md#recovery-and-updates) · [위임 예제](docs/delegation.md) · [MIT](LICENSE)
