<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="brand/lockup-dark.svg"><img src="brand/lockup.svg" width="248" alt="Tactpin"></picture></p>

# 한 번 고친 기준을 다음 AI에게.

Claude Code에 “건수가 적어도 주문 실패부터 보여 줘”라고 한 번 알려 주세요. 다음 주 Codex CLI가 같은 보고를 맡을 때 Tactpin이 승인한 문장을 건네고, 결과에서 순서까지 확인합니다.

[English](README.md) · [소개 페이지](https://seungho-apps.vercel.app/tactpin?lang=ko) · **[v0.7.0 다운로드](https://github.com/sh5623/tactpin/releases/tag/v0.7.0)** · [설치 안내](INSTALL.md) · [이전 및 복원](docs/personal.ko.md) · [MIT](LICENSE)

[![이번 주 검색 지연 7건을 먼저 쓴 초안을 고치면 다음 주에는 다른 도구가 주문 실패 2건을 먼저 보고합니다.](brand/handoff-ko.svg)](#설치-없이-체험하기)

## 지금 쓰는 에이전트에게 맡기기

아래 문장을 복사해 에이전트에 붙여 넣으세요. 처음에는 Git 프로젝트나 별도 봇 없이 업무 하나로 시작할 수 있습니다.

```text
https://github.com/sh5623/tactpin 에서 v0.7.0을 받아 INSTALL.md에 따라 Tactpin을 설치해 줘.
첫 업무는 주간 보고야. 지금 쓰는 에이전트만 연결하고 바뀔 파일과 전달할 내용을 먼저 보여 줘.
기존 자료는 가져오지 마.
```

| 시작 방법 | 무엇을 받나요? |
|---|---|
| [스킬 ZIP](https://github.com/sh5623/tactpin/releases/download/v0.7.0/tactpin-skill-v0.7.0.zip) | 스킬 ZIP의 `tactpin/` 전체를 사용하세요. 로컬 실행 파일이 포함되어 있습니다. |
| [플러그인 ZIP](https://github.com/sh5623/tactpin/releases/download/v0.7.0/tactpin-plugin-0.7.0.zip) | 마켓플레이스 ZIP을 풀고 최상위 폴더를 Claude Code나 Codex CLI에 등록하세요. |
| [이전 안내](docs/personal.ko.md) | 기존 0.6 폴더와 별개인 새 경로에서 먼저 확인하세요. |

[소스 ZIP](https://github.com/sh5623/tactpin/releases/download/v0.7.0/tactpin-v0.7.0.zip) · [SHA-256 체크섬](https://github.com/sh5623/tactpin/releases/download/v0.7.0/SHA256SUMS.txt)

## 설치 없이 체험하기

Node.js 20 이상과 macOS 또는 Linux에서 실행하세요.

```sh
git clone --depth 1 --branch v0.7.0 https://github.com/sh5623/tactpin.git
cd tactpin
node src/tactpin.mjs try
```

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

폴더 이름은 한국어 환경에서도 영어로 유지합니다. 새 메모는 `Inbox/`에 모으고 [주간 검토](docs/inbox.md)에서 필요한 내용만 지침으로 제안하세요. 가져온 자료는 `Sources/`, 검토 내역은 `Records/`, 공통 기준은 `Shared/`에 생깁니다.

**Obsidian이나 Orca에서 폴더를 여세요.** 직접 작성한 노트, 읽기 자료와 승인한 지침은 별도로 관리합니다. 업무가 늘면 공통 기준, 자료와 검진 기록이 생깁니다. 백업할 때는 숨겨진 `.tactpin`까지 포함하세요.

- **여러 도구 연결**  에이전트 하나로 쓰거나, 기존 봇에 스킬을 추가하거나, 위임용 봇 폴더를 새로 준비하세요. 같은 모델을 사용하는 두 봇도 각각 연결합니다.
- **전달 범위 확인**  작업별 기준과 검사 조건을 고정합니다. 오래된 결과는 다시 확인하고 같은 검사가 두 번 연속 실패하면 자동 재시도를 멈춥니다.
- **기존 지식 이전**  문서별 용도와 관련 업무를 지정하고, 충돌하는 문장은 보류하세요. 배정 자체로 지침이 전달되지는 않습니다.

실행·예약·메시지 발송은 연결한 호스트가 담당합니다. 검사는 지정한 문자 조건을 확인하며 사실 판단은 별도로 필요합니다. 서로 신뢰하지 않는 도구에는 운영체제 차원의 격리가 필요합니다.

[CLI와 MCP](INSTALL.md#stdio-mcp) · [설계와 저장 위치](docs/architecture.md) · [0.5 복구](INSTALL-0.5.md)
