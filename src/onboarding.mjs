import { isAbsolute, parse, resolve } from 'node:path';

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
