<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/lockup-dark.svg"><img src="brand/lockup.svg" width="248" alt="Tactpin"></picture></p>

# 한 번 고친 기준을 다음 AI에게.

Claude Code에 “건수가 적어도 주문 실패부터 보여 줘”라고 한 번 알려 주세요. 다음 주 Codex CLI가 같은 보고를 맡을 때 Tactpin이 승인한 문장을 건네고, 결과에서 순서까지 확인합니다.

[English](README.md) · [소개 페이지](https://seungho-apps.vercel.app/tactpin?lang=ko) · **[v0.9.0 다운로드](https://github.com/sh5623/tactpin/releases/tag/v0.9.0)** · [한국어 안내](docs/personal.ko.md) · [설치와 복구](INSTALL.md) · [설계](docs/architecture.md) · [MIT](LICENSE)

[![이번 주 검색 지연 7건을 먼저 쓴 초안을 고치면 다음 주에는 다른 도구가 주문 실패 2건을 먼저 보고합니다.](brand/handoff-ko.svg)](#설치-없이-체험하기)

## 지금 쓰는 에이전트에게 맡기기

로컬 파일을 다룰 수 있는 에이전트에게 아래 문장을 보내세요. 먼저 업무 하나로 시작하고, 다음 도구를 연결할 때 필요한 지식만 고르세요.

```text
https://github.com/sh5623/tactpin 에서 v0.9.0을 받아 INSTALL.md에 따라 설치해 줘.
기존 설치가 있으면 덮어쓰지 말고 이전 계획을 먼저 보여 줘.
처음이라면 주간 보고로 시작하고 지금 쓰는 에이전트만 연결해 줘.
기존 자료는 그대로 두고 바뀔 파일과 전달할 내용을 적용 전에 보여 줘.
```

| 시작 방법 | 사용법 |
|---|---|
| [스킬 ZIP](https://github.com/sh5623/tactpin/releases/download/v0.9.0/tactpin-skill-v0.9.0.zip) | 실행 파일이 들어 있는 `tactpin/` 폴더 전체를 사용하세요. |
| [플러그인 ZIP](https://github.com/sh5623/tactpin/releases/download/v0.9.0/tactpin-plugin-0.9.0.zip) | 압축을 푼 최상위 폴더를 Claude Code나 Codex CLI에 [로컬 마켓플레이스로 등록](INSTALL.md#pick-one-entry-point)하세요. |
| [기존 0.6·0.7·0.8 자료실](INSTALL.md#upgrade-from-06-07-or-08) | 전체 백업 후 [이전 절차](docs/personal.ko.md#06-07-또는-08을-사용하던-경우)에 따라 새 폴더에 사본을 만드세요. 기존 기기에서 이전을 확정하면 활성 등록이 바뀝니다. |

[소스 ZIP](https://github.com/sh5623/tactpin/releases/download/v0.9.0/tactpin-v0.9.0.zip) · [SHA-256 체크섬](https://github.com/sh5623/tactpin/releases/download/v0.9.0/SHA256SUMS.txt)

## v0.9.0에서 달라진 일

환불 기한이 14일에서 30일로 늘었습니다. **문서 한 곳만 고치면** 고객 상담 봇과 이용 안내를 쓰는 에이전트가 다음 조회부터 모두 30일로 안내할 수 있습니다. 바로 아래에 적어 둔 비공개 메모는 전달되지 않습니다.

- **[가져온 문서를 바로 편집하세요.](docs/documents.md)** 검토를 마친 뒤 `make-editable`로 전환하면 예전 폴더 없이 `Shared/`에서 관리할 수 있습니다. 참고 문구는 저장 후 다음 조회부터 반영됩니다. 지침 변경은 기본적으로 검토를 거칩니다. 모든 편집자를 신뢰할 때만 `trusted`로 자동 반영하세요. 폐기 표시가 있으면 적용을 보류합니다.
- **[시작 글에서 참고 자료를 여세요.](docs/brief.md#use-it-from-an-agent)** 같은 계정과 프로젝트 폴더에서 안내된 명령을 실행하면 MCP 없이도 허용된 구간을 읽을 수 있습니다. 등록된 폴더에서 훅이 실행됐지만 지침을 전달하지 못하면 [중지 안내](docs/routing8.md#시작-글이-없을-때)가 표시됩니다.
- **[저장 중 강제 종료돼도 다시 시도하세요.](docs/recovery.md)** 같은 연결에서 원래 내용과 `requestId`로 [메모](docs/inbox.md)를 다시 보내세요. Tactpin이 종료된 프로세스의 잠금을 풀고 중복 없이 저장을 마칩니다.
- **[바뀐 기준으로 판단을 검증하세요.](docs/operations.md)** `lint`로 끊긴 링크를 찾고 `usage`로 조회·위임 횟수를 확인합니다. `cases`로 사례를 등록하고 `eval`의 질문만 새 에이전트에게 건넨 뒤 `score`로 답변을 검사하세요. 연습 결과는 실제 업무 평가와 분리됩니다.

업무 노트에서 날짜나 시간만 공유하려면 [공유 구간](docs/live.md)을 지정하세요. [소풍 시간을 바꿔 직접 비교하기](https://seungho-apps.vercel.app/tactpin?lang=ko#example)

## 설치 없이 체험하기

macOS 또는 Linux에서 Node.js 20 이상을 사용하세요. 이미 ZIP을 풀었다면 패키지 루트에서 마지막 두 명령만 실행하세요.

```sh
git clone --depth 1 --branch v0.9.0 https://github.com/sh5623/tactpin.git
cd tactpin
node src/tactpin.mjs --version
node src/tactpin.mjs try
```

버전이 `0.9.0`인지 확인하세요.

두 봇이 반대 의견을 냈을 때 같은 주제의 질문이 하나로 모입니다. 예시 답변 두 개를 검사해 순서를 어긴 답변은 `failed`, 기준을 지킨 답변은 `passed`로 표시합니다. 임시 폴더는 실행 후 삭제됩니다. 모델이나 API 키를 쓰지 않습니다.

| 주문 실패를 먼저 보고하려면 | 이번 보고서 | 다음 주 다른 에이전트 |
|---|---|---|
| 이번만 | 주문 실패부터 | 원래 건수순 |
| 이 업무에 계속 | 주문 실패부터 | 주문 실패부터 |
| 기존 기준 유지 | 건수순 | 건수순 |

## 지식은 내 폴더에 남습니다

```text
~/Tactpin/
├── Start.md
├── Inbox/
│   └── README.md
└── Work/
    └── 주간 보고.md
```

**Obsidian이나 Orca에서 폴더를 여세요.** 한국어 환경에서도 관리 폴더는 영어 이름을 씁니다. 반입한 자료는 `Sources/`, 검토 내역은 `Records/`, 편집용으로 전환한 문서는 `Shared/`에 생깁니다. 백업에는 숨겨진 `.tactpin/`까지 포함하세요.

- **여러 도구 연결**  에이전트 하나로 쓰거나, 기존 봇에 스킬을 추가하거나, 위임용 봇 폴더를 새로 준비하세요. 같은 모델을 사용하는 두 봇도 각각 연결합니다.
- **전달 범위 확인**  작업별 기준과 검사 조건을 고정합니다. 오래된 결과는 다시 확인하고 같은 검사가 두 번 연속 실패하면 자동 재시도를 멈춥니다.
- **기존 지식 이전**  문서별 용도와 관련 업무를 지정하고, 충돌하는 문장은 보류하세요. 배정 자체로 지침이 전달되지는 않습니다.

실행·예약·메시지 발송은 연결한 호스트가 담당합니다. 검사는 지정한 문자 조건을 확인하며 사실 판단은 별도로 필요합니다. 서로 신뢰하지 않는 도구에는 운영체제 차원의 격리가 필요합니다.

[CLI와 MCP](INSTALL.md#stdio-mcp) · [설계와 저장 위치](docs/architecture.md) · [0.5 복구](INSTALL-0.5.md)
