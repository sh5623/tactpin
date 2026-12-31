<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/lockup-dark.svg"><img src="brand/lockup.svg" width="248" alt="Tactpin"></picture></p>

# 한 번 고친 기준을 다음 AI에게.

Claude Code에 “건수가 적어도 주문 실패부터 보여 줘”라고 한 번 알려 주세요. 다음 주 Codex CLI가 같은 보고를 맡을 때 Tactpin이 승인한 문장을 건네고, 결과에서 순서까지 확인합니다.

[English](README.md) · [소개 페이지](https://seungho-apps.vercel.app/tactpin?lang=ko) · **[v0.8.0 다운로드](https://github.com/sh5623/tactpin/releases/tag/v0.8.0)** · [한국어 안내](docs/personal.ko.md) · [설치와 복구](INSTALL.md) · [설계](docs/architecture.md) · [MIT](LICENSE)

[![이번 주 검색 지연 7건을 먼저 쓴 초안을 고치면 다음 주에는 다른 도구가 주문 실패 2건을 먼저 보고합니다.](brand/handoff-ko.svg)](#설치-없이-체험하기)

## 지금 쓰는 에이전트에게 맡기기

로컬 파일을 다룰 수 있는 에이전트에게 아래 문장을 보내세요. 먼저 업무 하나로 시작하고, 다음 도구를 연결할 때 필요한 지식만 고르세요.

```text
https://github.com/sh5623/tactpin 에서 v0.8.0을 받아 INSTALL.md에 따라 설치해 줘.
기존 설치가 있으면 덮어쓰지 말고 이전 계획을 먼저 보여 줘.
처음이라면 주간 보고로 시작하고 지금 쓰는 에이전트만 연결해 줘.
기존 자료는 그대로 두고 바뀔 파일과 전달할 내용을 적용 전에 보여 줘.
```

| 시작 방법 | 사용법 |
|---|---|
| [스킬 ZIP](https://github.com/sh5623/tactpin/releases/download/v0.8.0/tactpin-skill-v0.8.0.zip) | 실행 파일이 들어 있는 `tactpin/` 폴더 전체를 사용하세요. |
| [플러그인 ZIP](https://github.com/sh5623/tactpin/releases/download/v0.8.0/tactpin-plugin-0.8.0.zip) | 압축을 푼 최상위 폴더를 Claude Code나 Codex CLI에 [로컬 마켓플레이스로 등록](INSTALL.md#pick-one-entry-point)하세요. |
| [기존 0.6 또는 0.7 자료실](docs/personal.ko.md#06-또는-07을-사용하던-경우) | 전체 백업 후 새 폴더에 사본을 만드세요. 기존 기기에서 이전을 확정하면 활성 등록이 바뀝니다. |

[소스 ZIP](https://github.com/sh5623/tactpin/releases/download/v0.8.0/tactpin-v0.8.0.zip) · [SHA-256 체크섬](https://github.com/sh5623/tactpin/releases/download/v0.8.0/SHA256SUMS.txt)

## v0.8.0에서 달라진 일

소풍 시간이 오전 10시에서 오후 2시로 바뀌었다면 [공유 구간](docs/live.md)을 고쳐 저장하세요. 다음에 연결된 에이전트가 회의록을 쓸 때 새 시각을 읽습니다. 같은 노트에서 공유하지 않은 부분은 전달하지 않습니다. [시간을 바꿔 직접 비교하기](https://seungho-apps.vercel.app/tactpin?lang=ko#example)

- **업무별 시작 지도**에 꼭 지킬 조건과 열어 볼 자료를 적습니다. 글이 길면 생략한 항목 수와 조회 방법을 알려 줍니다. [지도 설정](docs/brief.md)
- **프로젝트별 연결**로 한 프로젝트에 훅 충돌이 생겨도 다른 업무를 계속합니다. Orca 계정이 설정을 공유하면 공용 실행기와 경로 진단을 사용할 수 있습니다. [프로필 연결](docs/routing8.md)
- **메모 동시 저장** 중 잠금이 겹치면 잠시 기다렸다가 다시 시도합니다. 응답이 끊겨도 원래 요청 ID로 재시도하면 같은 메모가 두 번 생기지 않습니다. [메모 검토](docs/inbox.md)

## 설치 없이 체험하기

macOS 또는 Linux에서 Node.js 20 이상을 사용하세요. 이미 ZIP을 풀었다면 패키지 루트에서 마지막 두 명령만 실행하세요.

```sh
git clone --depth 1 --branch v0.8.0 https://github.com/sh5623/tactpin.git
cd tactpin
node src/tactpin.mjs --version
node src/tactpin.mjs try
```

버전이 `0.8.0`인지 확인하세요.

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

**Obsidian이나 Orca에서 폴더를 여세요.** 한국어 환경에서도 관리 폴더는 영어 이름을 씁니다. 반입한 자료는 `Sources/`, 검토 내역은 `Records/`, 공통 기준은 `Shared/`에 생깁니다. 백업에는 숨겨진 `.tactpin/`까지 포함하세요.

- **여러 도구 연결**  에이전트 하나로 쓰거나, 기존 봇에 스킬을 추가하거나, 위임용 봇 폴더를 새로 준비하세요. 같은 모델을 사용하는 두 봇도 각각 연결합니다.
- **전달 범위 확인**  작업별 기준과 검사 조건을 고정합니다. 오래된 결과는 다시 확인하고 같은 검사가 두 번 연속 실패하면 자동 재시도를 멈춥니다.
- **기존 지식 이전**  문서별 용도와 관련 업무를 지정하고, 충돌하는 문장은 보류하세요. 배정 자체로 지침이 전달되지는 않습니다.

실행·예약·메시지 발송은 연결한 호스트가 담당합니다. 검사는 지정한 문자 조건을 확인하며 사실 판단은 별도로 필요합니다. 서로 신뢰하지 않는 도구에는 운영체제 차원의 격리가 필요합니다.

[CLI와 MCP](INSTALL.md#stdio-mcp) · [설계와 저장 위치](docs/architecture.md) · [0.5 복구](INSTALL-0.5.md)
