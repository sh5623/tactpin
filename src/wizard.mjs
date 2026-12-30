import { createInterface } from 'node:readline/promises';
import { join } from 'node:path';
import { isatty } from 'node:tty';
import { onboarding } from './onboarding.mjs';
import { paths, plan, planSpace } from './install.mjs';
import { registry } from './projects.mjs';
import { trial } from './trial.mjs';

function describePlan(review, title, label) {
  const row = (en, kr, value) => value && '  ' + label(en, kr) + '  ' + value;
  return [
    label('Review changes', '변경 내용 확인') + ' · ' + title,
    row('Work', '업무', review.id + (review.checkout ? ' · ' + review.checkout : '')),
    row('Coding tool', '코딩 도구', review.agent && (review.agent === 'claude' ? 'Claude Code' : 'Codex CLI')),
    row('Open this note', '시작 문서', review.notes?.start),
    row('Editable note', '직접 쓰는 업무 노트', review.notes?.area),
    row('Approved snapshot', '에이전트가 받을 기준', review.privateMap),
    ...(review.notes?.create ?? []).map(f => row('Create note file', '노트 파일 생성', f)),
    ...(review.notes?.update ?? []).map(f => row('Update view', '보기 갱신', f)),
    ...(review.notes?.conflicts ?? []).map(f => row('Keep edits', '직접 편집한 문서 유지', f)),
    row('Copy private text to visible notes', '보이는 폴더로 복사할 기존 기준', review.copyToNotes),
    row('Active text', '현재 적용 기준', review.approvedText),
    row('Connection registry', '연결 목록', review.registry),
    ...review.createDirectories.map(dir => row('Create folder', '폴더 생성', dir)),
    row('Preference', '저장할 문장', review.preference ??
      (review.map === 'create' ? label('Skip for now', '이번에는 건너뜀') : label('Keep existing', '기존 내용 유지'))),
    row('Runtime', '설치 경로', review.engine),
    row('New runtime files', '설치할 실행 파일', review.installModules.join(', ')),
    row('Scope', '훅 적용 범위', review.delivery === 'manual' ? label('Manual, no hook changes', '수동 전달, 훅 변경 없음')
      : review.mode === 'local' ? label('This checkout', '이 작업 폴더') : label('Agent profile', '에이전트 프로필')),
    row('Hook settings', '훅 설정', review.settings),
    row('Local Git exclude', '로컬 Git 제외 파일', review.exclude),
    row('Automatic facts', '사실 자동 반영', review.autoFactSource ?? label('Off', '꺼짐')),
    row('Bot folder', '봇 폴더', review.bot?.directory ?? label('No bot changes', '변경 없음')),
    row('Project skill', '프로젝트 스킬', review.bot?.skill),
    ...(review.bot?.create ?? []).map(f => row('Create', '생성', f)),
    ...(review.bot?.refresh ?? []).map(f => row('Refresh', '갱신', f)),
    ...(review.bot?.preserved ?? []).map(f => row('Keep owner edits', '편집본 유지', f)),
    row('Hook command', '실행할 훅 명령', review.command),
    review.checkout && label('Linked worktrees share the map. Local hooks run in the selected checkout.',
      '연결된 워크트리는 같은 기준을 사용합니다. 로컬 훅은 선택한 폴더에서만 실행됩니다.'),
    label('Check sharing and sync on your notes folder before saving.', '저장 전에 노트 폴더의 공유·동기화 설정을 확인하세요.'),
  ].filter(Boolean).join('\n');
}

export async function wizard(options, ask, show) {
  const { question, choices, agentQuestion } = onboarding(options.lang);
  const ko = options.lang === 'ko';
  const label = (en, kr) => ko ? kr : en;
  async function chooseFolder() {
    if (options.folder || !options.interactive || registry(paths(options.home).brain).notes) return options.folder;
    const suggested = join(options.home, 'Tactpin');
    return (await ask(label('Notes folder (Enter for default)', '업무 폴더 절대 경로 (Enter로 기본값 사용)') +
      ' [' + suggested + '] ')).trim() || suggested;
  }
  if (!options.project) {
    show(label('Try one correction or set up your own notes.', '교정 한 건을 체험하거나 내 업무 폴더를 만드세요.'));
    show(label('1. Try a sample   2. Create a work folder   3. Connect my project',
      '1. 예시로 교정 체험하기   2. 개인 업무 폴더 만들기   3. 내 프로젝트에 적용하기'));
    let start = (await ask(label('Choose 1, 2 or 3 ', '시작 방법 선택 (1, 2, 3) '))).trim();
    if (start === '1') {
      show(label('Report order failures before slow searches.', '주문 실패를 검색 지연보다 먼저 보고해 줘.'));
      const scope = (await ask(label('1. Always for this work   2. Only once   3. Do not save ',
        '1. 이 업무에 계속   2. 다음 한 번만   3. 저장 안 함 '))).trim();
      if (!/^[123]$/.test(scope)) throw Error(label('Choose a listed number.', '목록에서 번호를 선택하세요.'));
      const example = trial({ lang: options.lang, scope: ['project','once','reject'][Number(scope) - 1] });
      show(label('Next report · ', '다음 보고 · ') + example.next.response);
      show(label('Following report · ', '그다음 보고 · ') + example.following.response);
      if (example.missed) show(label('Reversed order · check failed as expected.', '순서를 뒤집은 답변 · 순서 오류 감지'));
      show(example.notice);
      start = (await ask(label('2. Create folder   3. Connect project   Enter to finish ',
        '2. 폴더 만들기   3. 프로젝트 연결   Enter로 마치기 '))).trim();
      if (!start) return { applied: false, trial: true };
    }
    if (start === '3') {
      const project = (await ask(label('Git project (absolute path) ', 'Git 프로젝트 절대 경로 '))).trim();
      if (!project) throw Error(label('Choose a Git project.', 'Git 프로젝트를 선택하세요.'));
      return wizard({ ...options, project }, ask, show);
    }
    if (start !== '2') throw Error(label('Choose a listed number.', '목록에서 번호를 선택하세요.'));
    if (options.local || options.delivery || options.agent) throw Error('Use project mode with agent or hook options.');
    const id = options.id ?? ((await ask(label('Work ID [desk] ', '업무 ID [desk] '))).trim() || 'desk');
    const opt = { ...options, id, folder: await chooseFolder() };
    const first = planSpace(opt);
    show(label('No secrets or action permissions. Preferences can reach the provider.',
      '기준이 모델 제공자에게 전달될 수 있습니다. 비밀값이나 실행 권한은 적지 마세요.'));
    const rule = first.preview.map === 'create' ?
      (await ask(label('One recurring preference (Enter to skip) ', '매번 쓸 기준 한 줄 (Enter로 건너뛰기) '))).trim() : '';
    const review = planSpace(opt, rule).preview;
    show(describePlan(review, label('Personal work folder', '개인 업무 폴더'), label));
    if ((await ask(label('Type APPLY to save, Enter to cancel ', '저장하려면 APPLY 입력, 취소하려면 Enter '))).trim() !== 'APPLY') {
      return { applied: false, cancelled: true };
    }
    const receipt = planSpace(opt, rule).apply(review.confirm);
    show(label('Saved. Open ', '저장했습니다. 시작 문서 열기 · ') + receipt.notes.start);
    const command = "node '" + join(receipt.engine, 'cli.mjs').replaceAll("'", "'\\''") + "' context --space " + id;
    show(label('Review the approved context with ', '승인한 기준 확인 · ') + command);
    return receipt;
  }
  show(question);
  choices.forEach(({ label, description }, i) => show((i + 1) + '. ' + label + ' — ' + description));
  const choice = (await ask(label('Choose 1, 2 or 3: ', '번호 선택 (1, 2, 3) '))).trim();
  if (!/^[123]$/.test(choice)) throw Error(label('Choose a listed number.', '목록에서 번호를 선택하세요.'));
  const mode = choices[Number(choice) - 1].mode;
  const botHome = mode === 'existing-bot'
    ? (await ask(label('Existing bot folder (absolute path): ', '기존 봇 폴더의 절대 경로 '))).trim() : undefined;
  const agent = options.agent ?? (await ask(agentQuestion + ' [claude/codex] ')).trim();
  const id = options.id ?? (await ask(label('Local project ID (lowercase): ', '프로젝트 ID (영문 소문자) '))).trim();
  const config = { ...options, id, agent, mode, botHome, folder: await chooseFolder() };
  let change;
  try { change = plan(config); }
  catch (error) {
    if (options.delivery || !error.message.includes('--delivery manual')) throw error;
    show(label('A startup provider may already supply context. Manual delivery preserves its settings.',
      '기존 도구가 업무 기준을 전달하고 있을 수 있습니다. 수동 전달은 기존 설정을 그대로 둡니다.'));
    if ((await ask(label('Type MANUAL to continue without a new hook, Enter to cancel ',
      '훅을 추가하지 않으려면 MANUAL 입력, 취소하려면 Enter '))).trim() !== 'MANUAL') {
      return { applied: false, cancelled: true };
    }
    config.local = false;
    config.delivery = 'manual';
    change = plan(config);
  }
  show(label('Maps can reach the provider and logs. Never enter secrets or permission to act.',
    '기준이 모델 제공자와 로그에 전달될 수 있습니다. 비밀값과 실행 권한은 입력하지 마세요.'));
  const rule = change.summary.map === 'create'
    ? (await ask(label('One recurring preference (Enter to skip): ', '매번 쓸 기준 한 줄 (Enter로 건너뛰기) '))).trim() : '';
  const review = change.preview(rule);
  show(describePlan(review, choices[Number(choice) - 1].label, label));
  const answer = await ask(label('Type APPLY to accept the changes above, or Enter to cancel: ',
    '위 변경과 기준 저장에 동의하면 APPLY 입력, 취소하려면 Enter '));
  if (answer.trim() !== 'APPLY') return { applied: false, cancelled: true };
  const latest = plan(config);
  if (latest.preview(rule).confirm !== review.confirm) throw Error('Setup changed. Preview again.');
  const receipt = latest.apply(rule);
  show(label('Saved. Open ', '저장했습니다. 시작 문서 열기 · ') + receipt.notes.start);
  if (receipt.delivery === 'manual') show(label('Use context and delegate explicitly.', '필요할 때 context와 delegate로 전달하세요.'));
  else show(label('Check the ID and revision in a fresh coding session.', '새 코딩 세션에서 ID와 revision을 확인하세요.'));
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
