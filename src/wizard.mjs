import { createInterface } from 'node:readline/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { isatty } from 'node:tty';
import { cliMessage, onboarding, suggestFolder, validTitle } from './onboarding.mjs';
import { paths, plan, planSpace } from './install.mjs';
import { checkout, registry, validId } from './projects.mjs';
import { initialMap } from './workspace.mjs';
import { trial } from './trial.mjs';

function describePlan(review, title, label) {
  const row = (en, kr, value) => value && '  ' + label(en, kr) + '  ' + value;
  return [
    label('Review changes', '변경 내용 확인') + ' · ' + title,
    row('Work', '업무', review.id + (review.checkout ? ' · ' + review.checkout : '')),
    row('Work name', '업무 이름', review.title),
    row('Scope of changes', '적용 범위', review.scope),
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

const cancel = Symbol('cancel');
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";

export async function wizard(options, ask, show) {
  const ko = options.lang === 'ko';
  const label = (en, kr) => ko ? kr : en;
  const { question, choices, agentQuestion } = onboarding(options.lang);
  const home = options.home;
  const db = registry(paths(home).brain);
  const lines = (en, kr) => show(label(en, kr));

  async function input(prompt) {
    const raw = await ask(prompt);
    if (typeof raw !== 'string' || raw.trim() === ':cancel') throw cancel;
    return raw.trim();
  }

  async function select(prompt, valid = /^[123]$/) {
    for (;;) {
      const value = await input(prompt);
      if (valid.test(value)) return value;
      lines('Choose one of the listed numbers.', '목록의 번호를 입력하세요.');
    }
  }

  async function pathInput(prompt, fallback) {
    for (;;) {
      let path = await input(prompt);
      if (!path && fallback) return fallback;
      if (path.startsWith('~/')) path = join(home, path.slice(2));
      if (isAbsolute(path) && !/[\x00-\x1f\x7f]/.test(path) && resolve(path) !== '/') return resolve(path);
      lines('Use an absolute path or a folder under ~/.', '절대 경로나 ~/로 시작하는 하위 폴더를 입력하세요.');
    }
  }

  async function chooseFolder() {
    const suggested = suggestFolder(home);
    if (suggested !== join(home, 'Tactpin')) {
      lines('The default path is occupied. Keep those files and choose another folder.',
        '기본 위치가 사용 중입니다. 기존 자료는 유지하고 다른 폴더를 제안합니다.');
    }
    const prompt = label('Notes folder (Enter for default)', '업무 폴더 절대 경로 (Enter로 기본값 사용)');
    return pathInput(prompt + ' [' + suggested + '] ', suggested);
  }

  async function projectPath(current) {
    for (;;) {
      const path = current || await pathInput(label('Git project (absolute path) ', 'Git 프로젝트 절대 경로 '));
      try {
        checkout(path);
        return path;
      } catch (error) {
        if (error.code === 'ENOENT' || error.message.includes('Git 2.36')) throw error;
        show(cliMessage(error, options.lang));
        current = undefined;
      }
    }
  }

  async function workId(project, current, title) {
    if (title !== undefined && !validTitle(title)) throw Error('Use a short work title with letters, numbers, spaces or ._-');
    const ids = new Set([...db.projects, ...(db.spaces ?? [])].map(p => p.id));
    let fallback = 'desk';
    for (let n = 2; ids.has(fallback); n++) fallback = 'desk-' + n;
    let id = current;
    const prompt = label(project ? 'Project ID' : 'Work ID', project ? '프로젝트 ID' : '업무 ID');
    for (;;) {
      const suggested = project && !title ? '' : fallback;
      if (id === undefined) id = (await input(prompt + label(' (lowercase letters, digits or hyphens)',
        ' (영문 소문자, 숫자, 하이픈)') + (suggested ? ' [' + suggested + ']' : '') + ' ')) || suggested;
      if (validId(id)) return { id, title };
      if (!title && validTitle(id) && /\p{Script=Hangul}/u.test(id)) {
        title = id;
        show(label('Work name · ', '업무 이름 · ') + title);
      }
      lines('Use 1–48 lowercase letters, digits or hyphens. Start with a letter or digit. Example: weekly.',
        'ID는 영문 소문자나 숫자로 시작하며 하이픈을 포함해 1~48자입니다. 예시 ID는 weekly입니다.');
      id = undefined;
    }
  }

  async function chooseAgent(configured) {
    let agent = configured;
    for (;;) {
      agent ??= await input(agentQuestion + ' [claude/codex] ');
      agent = agent.toLowerCase();
      if (agent === 'claude' || agent === 'claude code') return 'claude';
      if (agent === 'codex' || agent === 'codex cli') return 'codex';
      lines('Enter claude or codex.', 'claude 또는 codex를 입력하세요.');
      agent = undefined;
    }
  }

  const chooseBot = () => pathInput(label('Existing bot folder (absolute path) ', '기존 봇 폴더의 절대 경로 '));

  async function prepare(config) {
    for (;;) {
      try {
        return config.project ? plan(config) : planSpace(config);
      } catch (error) {
        if (!config.delivery && config.project && error.message.includes('--delivery manual')) {
          lines('A startup provider may already supply context. Manual delivery preserves its settings.',
            '기존 도구가 업무 기준을 전달하고 있을 수 있습니다. 수동 전달은 기존 설정을 그대로 둡니다.');
          if (await input(label('Type MANUAL to continue without a new hook, Enter to cancel ',
            '훅을 추가하지 않으려면 MANUAL 입력, 취소하려면 Enter ')) !== 'MANUAL') throw cancel;
          config.local = false;
          config.delivery = 'manual';
          continue;
        }
        if (!options.interactive) throw error;
        const retry = (...patterns) => patterns.some(re => re.test(error.message));
        if (!db.notes && retry(/notes folder|notes cannot|Tactpin notes|keep notes separate|empty folder|absolute notes|notes marker/i)) {
          show(cliMessage(error, options.lang));
          config.folder = await chooseFolder();
        } else if (config.mode === 'existing-bot' && retry(/bot home|bot folder|bot directory|--bot-home/i)) {
          show(cliMessage(error, options.lang));
          config.botHome = await chooseBot();
        } else if (retry(/already bound|Already associated|another project already|already uses this name|another id|existing work title/i)) {
          show(cliMessage(error, options.lang));
          Object.assign(config, await workId(config.project, undefined, config.title));
        } else if (config.project && retry(/outside the engine checkout|target overlaps/i)) {
          show(cliMessage(error, options.lang));
          config.project = await projectPath();
        } else throw error;
      }
    }
  }

  async function firstPreference(id) {
    for (;;) {
      const rule = await input(label('One recurring preference (Enter to skip) ', '매번 쓸 기준 한 줄 (Enter로 건너뛰기) '));
      try {
        initialMap(id, rule);
        return rule;
      } catch (error) {
        show(cliMessage(error, options.lang));
      }
    }
  }

  try {
    lines('Type :cancel at any prompt to leave without saving.', '언제든 :cancel을 입력하면 저장하지 않고 종료합니다.');
    let project = options.project;
    if (!project) {
      lines('Try one correction or set up your own notes.', '교정 한 건을 체험하거나 내 업무 폴더를 만드세요.');
      lines('1. Try a sample   2. Create a work folder   3. Connect my project',
        '1. 예시로 교정 체험하기   2. 개인 업무 폴더 만들기   3. 내 프로젝트에 적용하기');
      let start = await select(label('Choose 1, 2 or 3 ', '시작 방법 선택 (1, 2, 3) '));
      if (start === '1') {
        lines('Report order failures before slow searches.', '주문 실패를 검색 지연보다 먼저 보고해 줘.');
        const scope = await select(label('1. Always for this work   2. Only once   3. Do not save ',
          '1. 이 업무에 계속   2. 다음 한 번만   3. 저장 안 함 '));
        const example = trial({ lang: options.lang, scope: ['project','once','reject'][Number(scope) - 1] });
        show(label('Next report · ', '다음 보고 · ') + example.next.response);
        show(label('Following report · ', '그다음 보고 · ') + example.following.response);
        if (example.missed) lines('Reversed order · check failed as expected.', '순서를 뒤집은 답변 · 순서 오류 감지');
        show(example.notice);
        start = await select(label('2. Create folder   3. Connect project   Enter to finish ',
          '2. 폴더 만들기   3. 프로젝트 연결   Enter로 마치기 '), /^[23]?$/);
        if (!start) return { applied: false, trial: true };
      }
      if (start === '3') project = await projectPath();
    } else if (options.interactive) project = await projectPath(project);

    const config = { ...options, project };
    let title = label('Personal work folder', '개인 업무 폴더');
    if (project) {
      show(question);
      choices.forEach(({ label, description }, i) => show((i + 1) + '. ' + label + ' — ' + description));
      const choice = await select(label('Choose 1, 2 or 3 ', '번호 선택 (1, 2, 3) '));
      const selected = choices[Number(choice) - 1];
      config.mode = selected.mode;
      title = selected.label;
      config.botHome = config.mode === 'existing-bot' ? await chooseBot() : undefined;
      config.agent = await chooseAgent(options.agent);
    } else if (options.local || options.delivery || options.agent) throw Error('Use project mode with agent or hook options.');
    Object.assign(config, await workId(project, config.id, config.title));
    if (options.interactive && !config.folder && !db.notes) config.folder = await chooseFolder();
    const change = await prepare(config);
    lines('Preferences can reach the provider and logs. Never enter secrets or standing permissions.',
      '기준이 모델 제공자와 로그에 전달될 수 있습니다. 비밀값이나 실행 권한은 적지 마세요.');
    const rule = (project ? change.summary : change.preview).map === 'create' ? await firstPreference(config.id) : '';
    const review = project ? change.preview(rule) : planSpace(config, rule).preview;
    show(describePlan(review, title, label));
    if (await input(label('Type APPLY to save the changes above, Enter to cancel ',
      '위 변경과 기준 저장에 동의하면 APPLY 입력, 취소하려면 Enter ')) !== 'APPLY') throw cancel;
    let receipt;
    if (project) {
      const latest = plan(config);
      if (latest.preview(rule).confirm !== review.confirm) throw Error('Setup changed. Preview again.');
      receipt = latest.apply(rule);
    } else receipt = planSpace(config, rule).apply(review.confirm);
    show(label('Saved. Open ', '저장했습니다. 시작 문서 열기 · ') + receipt.notes.start);
    const cli = 'node ' + quote(join(receipt.engine, 'cli.mjs'));
    const target = project ? ' --project ' + quote(receipt.checkout) + ' --agent ' + config.agent : ' --space ' + config.id;
    show(label('Read the approved context · ', '승인한 기준 확인 · ') + cli + ' context' + target);
    if (receipt.delivery === 'manual') lines('Use context and delegate explicitly. No automatic delivery.',
      '수동 전달입니다. 새 대화에서도 context로 조회하거나 delegate로 위임문을 전달하세요.');
    else lines('In a fresh coding session, compare the ID and revision with the actual startup header.',
      '새 코딩 세션에서 ID와 revision을 실제 시작 헤더와 비교하세요.');
    if (config.mode === 'existing-bot') show(label('Ask your existing bot to read ', '기존 봇에 다음 스킬을 읽어 달라고 하세요. ') + receipt.bot.skill);
    if (config.mode === 'new-bot') show(label('Open this bot folder in your agent host. ', '봇을 실행할 앱에서 이 폴더를 여세요. ') + receipt.bot.directory);
    if (receipt.backup) show(label('Settings backup ', '설정 백업 ') + receipt.backup);
    lines('Before handing off work, agree on checks with your agent. Try a sample with an intentional omission.',
      '위임 전에 에이전트와 검사 조건을 정하세요. 먼저 잘못된 응답을 걸러내는 예시를 체험할 수 있습니다.');
    show(cli + ' try --scope project --lang ' + (ko ? 'ko' : 'en'));
    show(label('Review a scoped correction · ', '업무 유형별 교정 검토 · ') + cli + ' teach' + target + ' < correction.json');
    return receipt;
  } catch (error) {
    if (error === cancel) return { applied: false, cancelled: true };
    throw error;
  }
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
