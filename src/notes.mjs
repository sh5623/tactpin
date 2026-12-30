import { createHash, randomUUID } from 'node:crypto';
import { isUtf8 } from 'node:buffer';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import {
  lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmdirSync,
  unlinkSync, writeFileSync,
} from 'node:fs';

const marker = '.tactpin-notes.json';
const maxNote = 512 * 1024;
const validId = id => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,47}$/.test(id);
const digest = text => createHash('sha256').update(text).digest('hex');
const stat = p => lstatSync(p, { throwIfNoEntry: false, bigint: true });
const identity = s => s ? [s.dev, s.ino, s.birthtimeNs].join('/') : null;
const owned = s => Number(s.uid) === process.getuid() && (s.mode & 0o022n) === 0n;
const inside = (p, parent) => p === parent || p.startsWith(parent + sep);

function directoryKey(dir) {
  const s = stat(dir);
  if (!s) return null;
  if (!s.isDirectory() || realpathSync(dir) !== dir || !owned(s) || stat(join(dir, '.git'))) {
    throw Error('Use an owned notes folder outside Git, without links or shared write access.');
  }
  return identity(s);
}

function location({ home, directory = join(home, 'Tactpin'), exclude = [] }) {
  if (!isAbsolute(directory) || !isAbsolute(home) || /[\x00-\x1f\x7f]/.test(directory) ||
      directory !== resolve(directory) || directory === sep || basename(directory).startsWith('.') || inside(home, directory)) {
    throw Error('Select a separate, absolute folder for your Tactpin notes.');
  }
  const reserved = ['.tactpin', '.local/share/tactpin', '.claude', '.codex', '.agents', '.orca']
    .map(name => join(home, name)).concat(exclude.filter(Boolean));
  const unsafe = ['.git', '.obsidian', '.ssh', '.aws', '.gnupg'];
  if (reserved.some(p => inside(directory, p) || inside(p, directory)) || directory.split(sep).some(s => unsafe.includes(s))) {
    throw Error('Keep notes separate from project checkouts, the engine and agent settings.');
  }
  for (let p = directory; p !== dirname(p); p = dirname(p)) {
    const info = stat(p);
    if ((info && !info.isDirectory()) || stat(join(p, '.git'))) {
      throw Error('Notes cannot be inside Git or a linked directory.');
    }
  }
  return directory;
}

function contents(path) {
  const info = stat(path);
  if (!info) return null;
  if (!info.isFile() || info.nlink !== 1n || !owned(info) || realpathSync(path) !== path || info.size > BigInt(maxNote)) {
    throw Error('Expected an owned, unlinked notes file up to 512 KiB.');
  }
  const data = readFileSync(path);
  if (!isUtf8(data) || data.includes(0)) throw Error('Expected plain UTF-8 Markdown.');
  return data.toString('utf8');
}

function manifest(dir, text) {
  if (text === null) {
    if (stat(dir) && readdirSync(dir).length) {
      throw Error('Choose an empty folder or a new Tactpin subfolder in your existing notebook.');
    }
    return { format: 'tactpin-notes', version: 1, projects: [], files: {} };
  }
  let book;
  try { book = JSON.parse(text); }
  catch { throw Error('Invalid notes marker. Check the selected folder.'); }
  if (book?.format !== 'tactpin-notes' || book.version !== 1 || !['en', 'ko'].includes(book.lang) ||
      !Array.isArray(book.projects) || book.projects.some(p => !validId(p?.id) ||
        (p.title !== undefined && typeof p.title !== 'string')) ||
      new Set(book.projects.map(p => p.id)).size !== book.projects.length ||
      !book.files || typeof book.files !== 'object' || Array.isArray(book.files) ||
      !Object.values(book.files).every(hash => typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash))) {
    throw Error('Unrecognized notes marker. Check the selected folder.');
  }
  return book;
}

export function readNote(options) {
  const { id } = options;
  const dir = location(options);
  if (!validId(id) || !directoryKey(dir) || !directoryKey(join(dir, 'areas')) ||
      !manifest(dir, contents(join(dir, marker))).projects.some(project => project.id === id)) {
    throw Error('This project has no registered note.');
  }
  const text = contents(join(dir, 'areas', id + '.md'));
  if (text === null) throw Error('The editable map is missing. Restore your note before review.');
  return text;
}

// Visible pages contain owner-approved text only. Keep raw inputs, sources, task IDs,
// literal acceptance checks and private profile information in the local ledger.
const language = lang => (en, ko) => lang === 'ko' ? ko : en;
const risky = value => /(?:[a-z]+:\/\/|(?:^|[\s:="'(<\x60])(?:~?[\\/]|[a-z]:[\\/])|[\w.+-]+@[\w.-]+\.\w+|\[\[|\]\()/i.test(value) ||
  /(?:bearer|password|token|secret|api[-_]?key)\s*[:=\s]|\b(?:gh[pousr]_|sk-|xox[baprs]-)\S+|-----BEGIN .*KEY-----/i.test(value);
const displayTitle = (title, fallback) =>
  typeof title === 'string' && title.length <= 80 && !risky(title) && /^[\p{L}\p{M}\d][\p{L}\p{M}\d ._-]*$/u.test(title)
    ? title : fallback;
const area = id => 'areas/' + id + '.md';
const viewPath = id => 'review/' + id + '.md';
const sections = {
  judgment: ['Decisions', '판단 기준'],
  lessons: ['Verified facts', '확인한 사실'],
  loops: ['Follow-ups', '검토 대기'],
  evals: ['Checks', '검사 기록'],
};
const lineBlock = (text, t) => text.trim().split(/\r\n?|\n|\u2028|\u2029/).map(line =>
  '    ' + (risky(line) ? t('[Private line hidden]', '[개인 정보가 있는 줄은 숨김]') : line)).join('\n');

function scratch(lang) {
  const t = language(lang);
  return [
    '# ' + t('My drafts', '내 메모'),
    t('[Home](../Start.md)', '[처음으로](../Start.md)'),
    t('Write questions and ideas here. Tactpin never sends this page to agents.',
      '정하지 않은 일과 떠오른 생각을 적으세요. 이 문서는 에이전트에게 전달되지 않습니다.'),
    t('When you decide, move the relevant line to a project note and ask your agent to review the change.',
      '결정한 문장은 해당 업무 노트로 옮긴 뒤 에이전트에게 변경 검토를 요청하세요.'),
    '## ' + t('Next time', '다음에 확인할 것'),
    '- [ ]',
  ].join('\n\n') + '\n';
}

function index(book, drafts, knowledge) {
  const t = language(book.lang);
  const links = book.projects.map(({ id, title }) => {
    const label = displayTitle(title, id);
    return '- [' + label + '](' + area(id) + ')  ·  [' +
      t('In use and history', '적용 기준과 이력') + '](' + viewPath(id) + ')';
  });
  return [
    '# Tactpin · ' + t('My work notes', '내 업무 노트'),
    t('Open this folder in a Markdown editor, Obsidian or Orca. Keep it private. Check sync settings before adding work information.',
      'Markdown 편집기나 Obsidian, Orca에서 이 폴더를 여세요. 업무 내용을 적기 전에 폴더의 공유와 동기화 설정을 확인하세요.'),
    '## ' + t('Workspaces', '업무별 노트'),
    links.length ? links.join('\n') :
      t('Ask your agent to connect a project when you are ready. Its note and review page will appear here.',
        '필요한 프로젝트를 에이전트에게 연결해 달라고 하세요. 여기에 업무 노트와 검토 문서가 생깁니다.'),
    drafts ? t('[Open my drafts](inbox/Notes.md)', '[내 메모 열기](inbox/Notes.md)') : t('Drafts live in inbox/.', '메모는 inbox/에 적으세요.'),
    knowledge && t('## Migrated knowledge', '## 이전한 업무 지식'),
    knowledge && t('Use the pages in knowledge/ as the working originals. Review changes to a shared or project map before delivery.',
      'knowledge/에 옮겨 온 원문을 읽고 편집하세요. 공통·업무 지도를 고친 뒤에는 전달 범위를 다시 검토하세요.'),
    knowledge === 'index' && t('[Open the knowledge index](knowledge/README.md)', '[업무 지식 지도 열기](knowledge/README.md)'),
    '## ' + t('Teach your agent a preference', '기준 하나 알려 주기'),
    t('1. Open a note in areas/ and write a recurring preference. For example, report failed orders before slow searches.\n' +
      '2. Ask your agent to review the change with review-map. Check what it will receive and confirm only the lines you want to use.\n' +
      '3. Check the review page, then start a fresh session. Ask what changed before you delegate the next task.',
      '1. areas/에서 업무 노트를 열고 반복할 기준을 적으세요. 예를 들어 “검색 지연보다 주문 실패를 먼저 보고한다.”\n' +
      '2. 에이전트에게 review-map으로 변경 내용을 보여 달라고 하세요. 실제 전달될 문장을 확인하고 승인하세요.\n' +
      '3. 적용 기준을 확인하고 새 대화를 여세요. 다음 일을 맡기기 전에 어떤 기준이 반영됐는지 물어보세요.'),
    t('Edit files in areas/ and inbox/. Tactpin generates Start.md and review/ from local records. Saving a note alone does not approve it.',
      '직접 쓰는 글은 areas/와 inbox/에 두세요. Start.md와 review/는 기록을 바탕으로 생성합니다. 노트 저장과 에이전트 적용 승인은 별개입니다.'),
  ].filter(Boolean).join('\n\n') + '\n';
}

function checkLabels(task, t) {
  const labels = {
    startsWith: t('Opening', '첫 문구'), endsWith: t('Closing', '끝 문구'),
    includes: t('Required text', '필수 문구'), excludes: t('Omitted text', '제외할 문구'),
    before: t('Order', '항목 순서'), output: t('Empty response', '빈 응답'),
  };
  if (task.status === 'stale') return t('Issue a new handoff', '새 기준으로 다시 위임하세요');
  const keys = task.status === 'failed' ? (task.failures ?? []) :
    [...new Set([task.checks, ...(task.additionalChecks ?? [])].flatMap(check => Object.keys(check ?? {})))];
  return keys.map(key => {
    const match = /^(\w+)(?:\[(\d+)\])?$/.exec(key);
    if (!match || !Object.hasOwn(labels, match[1])) return t('Review required', '검토 필요');
    return labels[match[1]] + (match[2] === undefined ? '' : ' #' + (Number(match[2]) + 1));
  }).join(', ');
}

function report({ id, title, lang, base, state = { items: [], tasks: [] }, revision, bytes, excerpt, pending, knowledge }, section) {
  const t = language(lang);
  const heading = displayTitle(title, id);
  const date = stamp => {
    if (!/^\d{4}-\d\d-\d\d/.test(stamp ?? '')) return '';
    const when = new Date(stamp);
    if (!Number.isFinite(when.getTime())) return '';
    const two = n => String(n).padStart(2, '0');
    return [when.getFullYear(), two(when.getMonth() + 1), two(when.getDate())].join('-') + ' · ';
  };
  const { items, tasks } = state;
  const applied = items.filter(row => !row.workflow && row.status === 'applied' && ['decision', 'fact'].includes(row.kind));
  const scoped = items.filter(row => row.workflow && row.status === 'applied');
  const open = items.filter(row => row.status === 'open' || row.interview?.conflict);
  const kinds = { decision: t('Decision', '판단'), fact: t('Fact', '사실'), gap: t('Follow-up', '검토 필요') };
  const statuses = {
    applied: t('In use', '적용 중'), once: t('Once only', '한 번만 사용'), replaced: t('Replaced', '교체'),
    retired: t('Retired', '철회'), rejected: t('Rejected', '반려'), routed: t('In review', '검토로 전환'),
    pending: t('Pending', '응답 대기'), passed: t('Passed', '통과'), failed: t('Failed', '불일치'),
    stale: t('Earlier instructions', '기준 변경으로 차단'),
  };
  const status = row => row.status === 'once' && row.usedBy ? t('Used once', '1회 사용 완료') :
    (Object.hasOwn(statuses, row.status) ? statuses[row.status] : t('Check status', '상태 확인'));
  const kind = row => Object.hasOwn(kinds, row.kind) ? kinds[row.kind] : t('Item', '항목');
  const subject = row => (row.interview?.conflict ? t('Queue conflict · ', '질문함 충돌 · ') : '') +
    (row.workflow ? displayTitle(row.workflow, 'Workflow') + ' · ' : '') + (row.kind === 'gap' ?
    (row.topic === 'Stale handoff' ? t('Prepare a fresh handoff', '바뀐 기준으로 다시 위임하기') :
      t('Check the worker response', '작업자의 응답 확인하기')) : displayTitle(row.topic, kind(row)));
  const list = (rows, fn) => rows.length ? rows.slice(-60).reverse().map(row => '- ' + fn(row)).join('\n') :
    t('No entries yet.', '아직 기록이 없습니다.');
  const history = items.filter(row => row.status !== 'open').sort((a, b) =>
    (a.closedAt ?? a.createdAt ?? '').localeCompare(b.closedAt ?? b.createdAt ?? ''));
  if (section) {
    const entries = section === 'loops' ? open : section === 'evals' ? tasks :
      history.filter(row => row.kind === (section === 'judgment' ? 'decision' : 'fact'));
    const describe = row => {
      if (section === 'evals') return date(row.checkedAt ?? row.createdAt) + status(row) + ' · ' + checkLabels(row, t);
      if (section === 'loops') {
        const queue = row.interview?.status;
        return date(row.createdAt) + kind(row) + ' · ' + subject(row) +
          (row.blocking ? t(' · Blocking', ' · 긴급') : '') +
          (queue === 'answered' ? t(' · Answer received, review required', ' · 답변 도착, 검토 필요') :
            queue ? t(' · Linked to bot queue', ' · 봇 질문함에 연결됨') : '');
      }
      const visible = ['applied','retired','replaced'].includes(row.status);
      return date(row.closedAt ?? row.createdAt) + status(row) + ' · ' + subject(row) +
        (row.checks ? ' · ' + checkLabels(row, t) : '') +
        (visible && row.text ? '\n\n' + lineBlock(row.text, t) + '\n' : '');
    };
    const help = {
      judgment: t('A one-time exception expires after dispatch. Retired rules stay in history.',
        '한 번만 쓴 예외는 위임 후 만료됩니다. 철회한 기준은 이력에만 남습니다.'),
      lessons: t('Check the cited source in your private queue before relying on a fact.',
        '사실을 활용하기 전에 비공개 질문함에서 해당 근거를 확인하세요.'),
      loops: t('Review questions with your agent. A reply alone cannot authorize a change.',
        '에이전트와 함께 질문을 검토하세요. 답변만으로 업무 기준은 바뀌지 않습니다.'),
      evals: t('A pass covers the requested checks. Confirm the actual work separately.',
        '통과는 지정한 조건을 만족했다는 뜻입니다. 실제 업무 결과도 따로 확인하세요.'),
    };
    return [
      '# ' + heading + ' · ' + t(...sections[section]) + ' · ' + entries.length,
      t('[Home](../../Start.md) · [Review](../', '[처음으로](../../Start.md) · [업무 검토](../') + id + '.md)',
      help[section], list(entries, describe),
      t('Latest 60 entries. Generated from local records.', '로컬 기록에서 만든 최근 60건입니다.'),
    ].join('\n\n') + '\n';
  }
  const approved = [base, ...applied.map(row => '- ' + row.text)].filter(Boolean).join('\n');
  const budget = [
    excerpt ? t('Selected excerpt', '선택한 부분만 적용') : '',
    Number.isInteger(bytes) ? bytes + t(' of 3,000 bytes', ' / 3,000바이트') : '',
    /^[a-f0-9]{16}$/.test(revision ?? '') ? t('Revision ', '기준 버전 ') + revision : '',
  ].filter(Boolean).join(' · ');
  return [
    '# ' + heading + ' · ' + t('Review', '검토'),
    t('[Home](../Start.md) · [Edit the note](../', '[처음으로](../Start.md) · [업무 노트 편집](../') + area(id) + ')',
    knowledge && [knowledge.common, knowledge.area].filter(validId)
      .map(key => '[' + key + '](../knowledge/areas/' + key + '.md)').join(' · '),
    Object.entries(sections).map(([key, labels]) => '[' + t(...labels) + '](' + key + '/' + id + '.md)').join(' · '),
    t('Generated from local records. The approved text below excludes draft edits. Use context to verify the latest agent input.',
      '로컬 기록에서 생성한 문서입니다. 아래에는 승인된 기준만 표시하며, 검토 전 편집은 제외합니다. 최신 전달 문장은 context로 확인하세요.'),
    pending && t('> **Draft changes pending.** Ask your agent to compare the edited note with review-map.',
      '> **검토 대기 중인 수정이 있습니다.** 에이전트에게 review-map으로 바뀐 부분을 보여 달라고 하세요.'),
    '## ' + t('Approved preferences', '승인한 기준'),
    budget,
    approved ? lineBlock(approved, t) : t('No preferences approved yet.', '아직 승인된 기준이 없습니다.'),
    scoped.length && t('## Named workflows only', '## 지정한 업무 유형에만 적용'),
    scoped.length && list(scoped, row => subject(row) + '\n\n' + lineBlock(row.text, t) + '\n'),
    '## ' + t('Needs your review', '확인할 일') + ' · ' + open.length,
    list(open, row => date(row.createdAt) + subject(row)),
    '## ' + t('Decision history', '반영 이력') + ' · ' + history.length,
    list(history, row => date(row.closedAt ?? row.createdAt) + status(row) + ' · ' + subject(row) +
      (['retired', 'replaced'].includes(row.status) && row.text ? '\n\n' + lineBlock(row.text, t) + '\n' : '')),
    '## ' + t('Handoff checks', '위임 검사') + ' · ' + tasks.length,
    list(tasks, task => date(task.checkedAt ?? task.createdAt) + status(task) + ' · ' + checkLabels(task, t)),
    t('Each list shows up to 60 recent records. Ask your agent for queue or status to inspect private details.',
      '목록마다 최근 기록을 최대 60건 표시합니다. 자세한 내용은 에이전트에게 queue 또는 status로 확인해 달라고 하세요.'),
  ].filter(Boolean).join('\n\n') + '\n';
}

// Only the dedicated folder and named files are inspected. No vault contents are imported.
function inspect(options) {
  const { id, initial, title, projects = [], noteHash, requireExisting, requireNew, requireFolder, requireNewFolder } = options;
  if (id !== undefined && !validId(id)) throw Error('Invalid project ID for notes.');
  const directory = location(options);
  const shapes = new Map();
  let parent = directory;
  while (!stat(parent)) {
    shapes.set(parent, null);
    parent = dirname(parent);
  }
  shapes.set(parent, directoryKey(parent));
  for (const name of ['areas', 'inbox', 'review', ...(id ? Object.keys(sections).map(k => 'review/' + k) : [])]) {
    const path = join(directory, name);
    shapes.set(path, directoryKey(path));
  }
  if (requireNewFolder && stat(join(directory, marker))) {
    throw Error('This notes folder belongs to another installation. Choose an empty folder.');
  }
  const before = contents(join(directory, marker));
  if ((requireExisting || requireFolder) && before === null) throw Error('Notes folder unavailable. Reconnect before creating any files.');
  const book = manifest(directory, before);
  const lang = options.lang ?? book.lang ?? 'en';
  if (!['en', 'ko'].includes(lang)) throw Error('Choose en or ko for notes.');
  book.lang = lang;
  const paths = [...shapes].filter(([, key]) => !key).map(([path]) => path);
  const summary = { directory, start: join(directory, 'Start.md'),
    area: id ? join(directory, 'areas', id + '.md') : null,
    review: id ? join(directory, 'review', id + '.md') : null,
    create: [], update: [], conflicts: [], createDirectories: paths.sort((a, b) => a.length - b.length) };
  const changes = [];
  function stage(path, old, text) {
    if (old === text) return;
    if (typeof text !== 'string' || text.includes('\0') || Buffer.byteLength(text) > maxNote) {
      throw Error('Notes files must be plain text up to 512 KiB.');
    }
    changes.push({ path, old, text });
    (old === null ? summary.create : summary.update).push(path);
  }
  function view(name, body) {
    const path = join(directory, name);
    const prior = contents(path);
    if (prior !== null && digest(prior) !== book.files[name]) {
      summary.conflicts.push(path);
      return;
    }
    stage(path, prior, body);
    book.files[name] = digest(body);
  }
  const drafts = join(directory, 'inbox', 'Notes.md');
  if (before === null) stage(drafts, null, scratch(lang));
  let areaFingerprint;
  if (id) {
    const project = book.projects.find(p => p.id === id);
    if (!project && requireExisting) throw Error('This project has no registered note.');
    if (project && requireNew) throw Error('Another project already uses this note. Select a different ID.');
    if (!project && stat(summary.area)) throw Error('Another note already uses this name. Choose a different project ID.');
    const old = contents(summary.area);
    if (project && old === null) throw Error('The editable map is missing. Restore your note before review.');
    if (!project) {
      const label = title ?? projects.find(p => p?.id === id)?.title;
      book.projects.push({ id, ...(label && { title: displayTitle(label, id) }) });
      stage(summary.area, null, initial || '# ' + id + '\n');
    }
    const current = old ?? (initial || '# ' + id + '\n');
    areaFingerprint = digest(current);
    // Match the registry's fingerprint of the complete note, even when only an excerpt is approved.
    summary.pending = !!options.knowledgePending || (!!noteHash && digest(JSON.stringify([current.trim()])) !== noteHash);
    const details = { ...options, lang, pending: summary.pending, base: options.base ?? initial ?? '' };
    view(viewPath(id), report(details));
    for (const key of Object.keys(sections)) view('review/' + key + '/' + id + '.md', report(details, key));
  }
  const library = options.hasLibrary ? (stat(join(directory, 'knowledge/README.md')) ? 'index' : 'folder') : null;
  view('Start.md', index(book, before === null || !!stat(drafts), library));
  stage(join(directory, marker), before, JSON.stringify(book, null, 2) + '\n');
  const seal = digest(JSON.stringify([summary, [...shapes], before, changes, areaFingerprint]));
  return { summary, changes, seal };
}

// Existing generated files are replaced atomically only while their recorded preimage matches.
function replace(path, expected, text) {
  if (!directoryKey(dirname(path)) || contents(path) !== expected) throw Error('Notes changed. Preview again.');
  if (text === null) return unlinkSync(path);
  const write = target => writeFileSync(target, text, { flag: 'wx', mode: 0o600 });
  if (expected === null) return write(path);
  const temp = path + '.' + randomUUID() + '.tmp';
  write(temp);
  try {
    if (contents(path) !== expected) throw Error('Notes changed. Preview again.');
    renameSync(temp, path);
  } finally {
    if (stat(temp)) unlinkSync(temp);
  }
}

export function notesPlan(options) {
  const { summary, changes, seal } = inspect(options);
  const directories = summary.createDirectories.slice();
  const written = [], created = [];
  function rollback() {
    for (const { path, text, old, key } of written.splice(0).reverse()) {
      try {
        if (key && directoryKey(dirname(path)) === key) replace(path, text, old);
      } catch { /* preserve later edits */ }
    }
    for (const { dir, key } of created.splice(0).reverse()) {
      try { if (key && directoryKey(dir) === key) rmdirSync(dir); } catch { /* keep nonempty directories */ }
    }
  }
  function apply() {
    if (inspect(options).seal !== seal) throw Error('Notes changed. Preview again.');
    try {
      for (const dir of directories) {
        if (!directoryKey(dirname(dir))) throw Error('Notes parent moved. Preview again.');
        mkdirSync(dir, { mode: 0o700 });
        created.push({ dir, key: directoryKey(dir) });
      }
      for (const change of changes) {
        replace(change.path, change.old, change.text);
        written.push({ ...change, key: directoryKey(dirname(change.path)) });
      }
      return summary;
    } catch (error) {
      rollback();
      throw error;
    }
  }
  return { summary, seal, apply, rollback };
}

// A saved ledger is still authoritative if an optional human view cannot be refreshed.
export function refreshNotes(options) {
  try {
    const plan = notesPlan({ ...options, requireExisting: true });
    plan.apply();
    return plan.summary.conflicts.map(file => 'Preserved edits in ' + file + '. View not refreshed.');
  } catch {
    return ['Notes could not be refreshed. Check your notes folder, map and permissions.'];
  }
}
