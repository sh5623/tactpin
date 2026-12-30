import { lstatSync, opendirSync } from 'node:fs';
import { isAbsolute, join, parse, resolve } from 'node:path';

export const validTitle = title => typeof title === 'string' && /^[\p{L}\d][\p{L}\p{M}\d ._-]{0,79}$/u.test(title);

// Test only candidate destinations. On case-insensitive filesystems, a clone
// named ~/tactpin also occupies ~/Tactpin. Do not adopt or rename it.
export function suggestFolder(home) {
  if (!isAbsolute(home)) throw Error('Choose an absolute home directory.');
  for (let n = 0; n < 100; n++) {
    const candidate = join(home, n === 0 ? 'Tactpin' : n === 1 ? 'Tactpin Notes' : 'Tactpin Notes ' + n);
    const info = lstatSync(candidate, { throwIfNoEntry: false });
    if (!info) return candidate;
    if (info.isDirectory() && info.uid === process.getuid() && !(info.mode & 0o022)) {
      try {
        const dir = opendirSync(candidate, { bufferSize: 1 });
        try { if (!dir.readSync()) return candidate; }
        finally { dir.closeSync(); }
      } catch { /* choose another location */ }
    }
  }
  throw Error('Select a new notes directory with --folder.');
}

const copy = {
  en: {
    question: 'How should Tactpin connect this project?',
    choices: [
      { mode: 'existing-bot', label: 'Add one skill to an existing bot',
        description: 'Adds one Tactpin skill for this project to your bot folder. The bot keeps its role, memory, settings and other skills.' },
      { mode: 'new-bot', label: 'Create a local folder for a new bot',
        description: 'Creates a private folder on this computer with delegation and review instructions. Open it in the agent app you use. No online account or service is created.' },
      { mode: 'agent-only', label: 'Connect only Claude Code or Codex CLI',
        description: 'Only the coding tool you choose loads the preferences for this project. No bot files are created or changed.' },
    ],
    agentQuestion: 'Which coding tool should Tactpin connect?',
  },
  ko: {
    question: '이 프로젝트를 어떻게 연결할까요?',
    choices: [
      { mode: 'existing-bot', label: '기존 봇에 스킬 1개 추가',
        description: '쓰고 있는 봇 폴더에 이 프로젝트용 Tactpin 스킬 1개만 추가합니다. 봇의 역할·기억·설정과 다른 스킬은 그대로 둡니다.' },
      { mode: 'new-bot', label: '새 봇용 로컬 작업 폴더 만들기',
        description: '이 컴퓨터에 위임·검토 절차가 담긴 개인 폴더를 만듭니다. 사용 중인 에이전트 앱에서 열어 쓰며, 온라인 계정이나 서비스는 만들지 않습니다.' },
      { mode: 'agent-only', label: 'Claude Code 또는 Codex CLI만 연결',
        description: '선택한 코딩 도구만 이 프로젝트의 기준을 불러옵니다. 봇 파일은 만들거나 바꾸지 않습니다.' },
    ],
    agentQuestion: '어느 코딩 도구를 연결할까요?',
  },
};

export function onboarding(lang = 'en') {
  if (!Object.hasOwn(copy, lang)) throw Error('Use --lang en or --lang ko.');
  return structuredClone(copy[lang]);
}

export function onboardingMenu(lang = 'en') {
  const ko = lang === 'ko';
  return {
    start: ko ? ['예시로 교정 체험하기', '개인 업무 폴더 만들기', '내 프로젝트에 적용하기']
      : ['Try a correction', 'Create a personal work folder', 'Connect my project'],
    commands: {
      sample: 'try --lang ' + lang,
      interactive: 'onboard --interactive --lang ' + lang,
      preview: 'init --id desk --lang ' + lang,
      apply: 'init --id desk --lang ' + lang + ' --apply --confirm TOKEN',
      context: 'context --space desk',
      correction: 'teach --space desk < correction.json',
      checks: 'try --scope project --lang ' + lang,
    },
    steps: ko ? [
      'Git 없이 init으로 업무 폴더를 만들 수 있습니다. 업무 이름은 --title에 한글로, ID는 영문 소문자와 숫자, 하이픈으로 지정하세요.',
      '첫 기준을 저장하려면 --rule-stdin과 같은 한 줄을 미리보기와 적용에 모두 사용하세요. --folder는 전용 폴더의 절대 경로입니다.',
      '범위와 내용을 확인한 뒤 동의할 때만 TOKEN에 confirm 값을 넣으세요. 설치된 CLI에서 context로 승인본을 읽습니다.',
      '기준 한 줄은 검사 조건을 만들지 않습니다. 에이전트와 함께 검사 조건을 정하고 예시 응답에서 누락을 찾아보세요.',
    ] : [
      'Use init without Git. Give the work a name with --title and an ID with lowercase letters, digits or hyphens.',
      'To save a first preference, include --rule-stdin and the same line in preview and apply. Use --folder for an absolute dedicated directory.',
      'Review the scope and content. Only after approval replace TOKEN with confirm. Read context with the installed CLI.',
      'A preference alone does not create checks. Agree on checks with your agent and test a missed item.',
    ],
    ...onboarding(lang),
  };
}

// Keep diagnostics free of command bodies, proposed rules and account data.
const korean = [
  [/Unresolved path marker/, '경로 표시가 남았습니다. --bot-home 또는 --code-root를 지정하거나 다른 줄을 선택하세요.'],
  [/original --from|Review the migrated map/, '이전한 지도를 review-map으로 승인한 뒤 원본 --from 경로를 확인하세요.'],
  [/Preview this exact transition|Source or scope changed/, '변경 내용이 달라졌습니다. 새 미리보기의 파일과 범위를 다시 확인하세요.'],
  [/--title|display title|work title/i, '업무 이름은 한글이나 영문, 숫자로 시작하고 공백, 점, 밑줄, 하이픈을 포함해 80자까지 쓸 수 있습니다.'],
  [/lowercase|Use --id|Invalid project ID/i, 'ID에는 영문 소문자와 숫자, 하이픈을 1~48자 쓰세요. 예시 ID는 weekly입니다. 한글 이름은 --title "배송 보고"로 지정하세요.'],
  [/already associated with a Git project/i, '이미 프로젝트에 연결한 업무입니다. --project와 --agent로 확인하세요.'],
  [/already bound|different Git repository|another project already|already uses this name|another id/i, '이미 등록된 업무 또는 프로젝트입니다. 기존 연결과 ID를 확인하세요. 다른 저장소에는 새 ID를 사용하세요.'],
  [/notes folder unavailable|editable map is missing/i, '기존 업무 폴더나 노트를 찾을 수 없습니다. 원래 위치를 복구한 후 다시 시도하세요.'],
  [/absolute notes folder|absolute folder for your Tactpin notes|--folder/i, '업무 노트를 둘 전용 폴더의 절대 경로를 입력하세요. 홈 폴더와 별도의 경로가 필요합니다.'],
  [/already has a notes folder/i, '이미 등록한 업무 폴더가 있습니다. --folder를 생략하거나 원래 경로를 사용하세요.'],
  [/notes cannot be inside Git|owned notes folder|keep notes separate/i, 'Git 저장소와 에이전트 설정 폴더 밖에 있는 전용 폴더를 선택하세요. 링크나 공동 쓰기 폴더는 사용할 수 없습니다.'],
  [/empty folder|notes marker|notes folder belongs/i, '이미 내용이 있는 폴더입니다. 비어 있는 전용 폴더나 보관함 안의 새 하위 폴더를 지정하세요.'],
  [/bot home|bot folder|bot directory|--bot-home/i, '기존 봇의 절대 경로를 확인하세요. Git 저장소 밖에 있고 SOUL.md, AGENTS.md, CLAUDE.md 중 하나가 필요합니다.'],
  [/Git 2.36|spawnSync git ENOENT/i, '프로젝트 연결에는 Git 2.36 이상이 필요합니다. Git 없이 시작하려면 init을 사용하세요.'],
  [/Command failed: git|absolute Git project|identify this checkout|Unrecognized worktree|outside the engine checkout/i, '프로젝트의 Git 저장소를 확인하세요. 프로그램 설치 폴더와 다른 작업 폴더의 절대 경로를 지정하세요.'],
  [/Choose exactly one agent/i, '코딩 도구 이름으로 claude 또는 codex를 입력하세요.'],
  [/Use --mode|Choose --mode/i, '--mode에서 existing-bot, new-bot, agent-only 중 하나를 고르세요.'],
  [/--delivery manual/, '기존 시작 훅이나 설정을 먼저 확인하세요. 자동 전달을 유지하는 도구가 있으면 --delivery manual로 수동 연결을 미리 볼 수 있습니다.'],
  [/Disconnect.*Tactpin|Another release or command/i, '이전 Tactpin 연결을 확인하고 해당 연결을 먼저 해제하세요.'],
  [/Use --local|manual delivery has no hook/i, '등록한 훅 범위를 확인하세요. 수동 연결에서는 --local을 생략하세요.'],
  [/Possible standing permission/i, '실행 권한을 저장할 수 없습니다. 반복할 업무 기준만 입력하세요.'],
  [/500 UTF-8|nonempty rule/i, '첫 기준은 비어 있지 않은 한 줄로 적어 주세요. 한도는 UTF-8 500바이트입니다.'],
  [/--apply --confirm|preview again|confirmation/i, '변경 계획을 다시 확인하세요. 같은 입력에 --apply --confirm과 미리보기의 confirm 값을 추가해야 적용됩니다.'],
  [/No such standalone space/i, '독립 업무 ID를 확인하세요. Git 연결 후에는 --project와 --agent를 사용하세요.'],
  [/existing maps|edit your existing note/i, '이미 사용 중인 기준이 있습니다. 기존 노트를 편집한 다음 review-map으로 검토하세요.'],
  [/interactive onboarding needs/i, '대화형 설치에는 터미널이 필요합니다. 직접 실행이 어렵다면 init 또는 setup 미리보기를 사용하세요.'],
];

export function cliMessage(error, lang = 'en') {
  if (error instanceof SyntaxError) return lang === 'ko' ? 'JSON 형식과 파일을 확인하세요.' : 'Invalid JSON. Review local files.';
  const message = error.message;
  if (lang === 'ko') return korean.find(([pattern]) => pattern.test(message))?.[1] ?? message;
  return message;
}

export function validateMode({ mode, botHome }) {
  if (!copy.en.choices.some(choice => choice.mode === mode)) {
    throw Error('Choose --mode existing-bot, new-bot or agent-only. Run onboard to compare the options.');
  }
  if (mode === 'existing-bot') {
    if (typeof botHome !== 'string' || !isAbsolute(botHome) || resolve(botHome) === parse(botHome).root ||
        /[\x00-\x1f\x7f]/.test(botHome)) throw Error('Use --bot-home with the absolute path to an existing bot folder.');
  } else if (botHome !== undefined) {
    throw Error('--bot-home is only valid for --mode existing-bot.');
  }
  return mode;
}
