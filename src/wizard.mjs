import { createInterface } from 'node:readline/promises';
import { isatty } from 'node:tty';
import { onboarding } from './onboarding.mjs';
import { plan } from './install.mjs';

function describePlan(review, title, label) {
  const row = (en, kr, value) => value && '  ' + label(en, kr) + '  ' + value;
  return [
    label('Review changes', '변경 내용 확인') + ' · ' + title,
    row('Project', '프로젝트', review.id + ' · ' + review.checkout),
    row('Coding tool', '코딩 도구', review.agent === 'claude' ? 'Claude Code' : 'Codex CLI'),
    row('Private preferences', '개인 기준 파일', review.privateMap),
    row('Connection registry', '연결 목록', review.registry),
    ...review.createDirectories.map(dir => row('Create folder', '폴더 생성', dir)),
    row('Preference', '저장할 문장', review.preference ??
      (review.map === 'create' ? label('Skip for now', '이번에는 건너뜀') : label('Keep existing', '기존 내용 유지'))),
    row('Runtime', '설치 경로', review.engine),
    row('New runtime files', '설치할 실행 파일', review.installModules.join(', ')),
    row('Scope', '훅 적용 범위', review.mode === 'local' ? label('This checkout', '이 작업 폴더') : label('Agent profile', '에이전트 프로필')),
    row('Hook settings', '훅 설정', review.settings),
    row('Local Git exclude', '로컬 Git 제외 파일', review.exclude),
    row('Automatic facts', '사실 자동 반영', review.autoFactSource ?? label('Off', '꺼짐')),
    row('Bot folder', '봇 폴더', review.bot?.directory ?? label('No bot changes', '변경 없음')),
    row('Project skill', '프로젝트 스킬', review.bot?.skill),
    ...(review.bot?.create ?? []).map(f => row('Create', '생성', f)),
    ...(review.bot?.refresh ?? []).map(f => row('Refresh', '갱신', f)),
    ...(review.bot?.preserved ?? []).map(f => row('Keep owner edits', '편집본 유지', f)),
    row('Hook command', '실행할 훅 명령', review.command),
    label('Linked worktrees share the map. Local hooks run in the selected checkout.',
      '연결된 워크트리는 같은 지도를 사용합니다. 로컬 훅은 선택한 폴더에서만 실행됩니다.'),
  ].filter(Boolean).join('\n');
}

export async function wizard(options, ask, show) {
  const { question, choices, agentQuestion } = onboarding(options.lang);
  const ko = options.lang === 'ko';
  const label = (en, kr) => ko ? kr : en;
  show(question);
  choices.forEach(({ label, description }, i) => show((i + 1) + '. ' + label + ' — ' + description));
  const choice = (await ask(label('Choose 1, 2 or 3: ', '번호 선택 (1, 2, 3) '))).trim();
  if (!/^[123]$/.test(choice)) throw Error(label('Choose a listed number.', '목록에서 번호를 선택하세요.'));
  const mode = choices[Number(choice) - 1].mode;
  const botHome = mode === 'existing-bot'
    ? (await ask(label('Existing bot folder (absolute path): ', '기존 봇 폴더의 절대 경로 '))).trim() : undefined;
  const agent = options.agent ?? (await ask(agentQuestion + ' [claude/codex] ')).trim();
  const id = options.id ?? (await ask(label('Local project ID (lowercase): ', '프로젝트 ID (영문 소문자) '))).trim();
  const change = plan({ ...options, id, agent, mode, botHome });
  show(label('Maps can reach the provider and logs. Never enter secrets or permission to act.',
    '기준이 모델 제공자와 로그에 전달될 수 있습니다. 비밀값과 실행 권한은 입력하지 마세요.'));
  const rule = change.summary.map === 'create'
    ? (await ask(label('One recurring preference (Enter to skip): ', '매번 쓸 기준 한 줄 (Enter로 건너뛰기) '))).trim() : '';
  const review = change.preview(rule);
  show(describePlan(review, choices[Number(choice) - 1].label, label));
  const answer = await ask(label('Type APPLY to accept the changes above, or Enter to cancel: ',
    '위 변경과 기준 저장에 동의하면 APPLY 입력, 취소하려면 Enter '));
  if (answer.trim() !== 'APPLY') return { applied: false, cancelled: true };
  const latest = plan({ ...options, id, agent, mode, botHome });
  if (latest.preview(rule).confirm !== review.confirm) throw Error('Setup changed. Preview again.');
  const receipt = latest.apply(rule);
  show(label('Saved. Check the ID and revision in a fresh coding session.', '저장했습니다. 새 코딩 세션에서 ID와 revision을 확인하세요.'));
  if (mode === 'existing-bot') show(label('Ask your existing bot to read ', '기존 봇에 다음 스킬을 읽어 달라고 하세요. ') + receipt.bot.skill);
  if (mode === 'new-bot') show(label('Open this bot folder in your agent host. ', '봇을 실행할 앱에서 이 폴더를 여세요. ') + receipt.bot.directory);
  if (receipt.backup) show(label('Settings backup ', '설정 백업 ') + receipt.backup);
  return receipt;
}

export async function interactive(options) {
  if (!isatty(0) || !isatty(1)) throw Error('Interactive onboarding needs a terminal. Use onboard for the choices and setup --mode to preview.');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const result = await wizard(options, prompt => rl.question(prompt), text => console.log(text));
    if (result.cancelled) console.log(options.lang === 'ko' ? '변경 없이 취소했습니다.' : 'Cancelled without changes.');
  }
  finally { rl.close(); }
}
