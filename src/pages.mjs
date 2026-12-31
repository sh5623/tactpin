import { readdirSync } from 'node:fs';
import { relative, dirname, join } from 'node:path';
import { operate } from './loop.mjs';
import { validId, plainFile } from './projects.mjs';
import { inside, sha, stat, read } from './vault.mjs';

export function labels(state) {
  const ko = state.lang === 'ko';
  return ko
    ? { work: '업무', log: '기록', common: '공통', health: '검진', rules: '결정', refs: '자료' }
    : { work: 'Work', log: 'Records', common: 'Shared', health: 'Checks', rules: 'Decisions', refs: 'Sources' };
}
const flat = (t) =>
  String(t)
    .replace(/[\x00-\x1f<>]/g, ' ')
    .replace(/[\[\]]/g, '');
const link = (title, page, from = 'Start.md') =>
  '[' + flat(title) + '](' + relative(dirname(from), page).split('/').map(encodeURIComponent).join('/') + ')';
export function addWork(state, id, title, group) {
  if (!validId(id) || state.works.some((w) => w.id === id)) throw Error('Give this work a unique lower-case ID.');
  for (const value of [title, ...(group === undefined ? [] : [group])]) {
    if (
      typeof value !== 'string' ||
      !value.trim() ||
      value.trim() !== value ||
      value.startsWith('.') ||
      value.length > 60 ||
      /[/\\:<>\x00-\x1f\[\]]/.test(value)
    )
      throw Error('Use a short, plain work name.');
  }
  const note = join(labels(state).work, group ?? '', title + '.md');
  if (state.works.some((w) => w.note.normalize().toLowerCase() === note.normalize().toLowerCase()))
    throw Error('A work note with that title exists.');
  state.works.push({ id, title, note });
}
export const workBy = (state, id) => {
  const w = state.works.find((w) => w.id === id);
  if (!w) throw Error('Unknown work ID.');
  return w;
};
export function locate(root, state) {
  // Keep a note's stable ID when its owner reorganises it in the work folder.
  const seen = new Set(),
    folder = labels(state).work;
  function walk(key, depth) {
    const path = inside(root, key);
    if (!stat(path)) return;
    if (!stat(path).isDirectory() || depth > 12) throw Error('Unexpected work folder.');
    for (const row of readdirSync(path, { withFileTypes: true })) {
      if (row.name.startsWith('.')) continue;
      const k = join(key, row.name);
      if (row.isDirectory()) {
        walk(k, depth + 1);
        continue;
      }
      if (!row.isFile() || !row.name.endsWith('.md')) continue;
      const t = read(inside(root, k), 2 * 1024 * 1024);
      const id = /^---\r?\n(?:[^\n]*\n){0,40}?work_id: ([a-z0-9-]+)\r?$/m.exec(t)?.[1];
      const w = id && state.works.find((w) => w.id === id);
      if (!w) continue;
      if (seen.has(id)) throw Error('Duplicate work_id. Keep one note per work.');
      w.note = k;
      seen.add(id);
    }
  }
  walk(folder, 0);
  for (const w of state.works)
    if (!seen.has(w.id)) throw Error('Work note missing or missing work_id. Restore it before proceeding.');
}

export function buildPages(state, root, writes, newIds = []) {
  const ko = state.lang === 'ko',
    l = labels(state),
    say = (a, b) => (ko ? a : b);
  const warnings = [],
    existing = state.views ?? {},
    views = { ...existing };
  const open = state.questions.filter((q) => q.status === 'open');
  const decisions = l.log + '/' + l.rules + '.md',
    checks = l.log + '/' + l.health + '.md',
    shared = l.common + '/' + l.rules + '.md';
  const view = (key, lines) => {
    const file = inside(root, key),
      old = plainFile(file) ? read(file) : null;
    const body = lines.join('\n') + '\n';
    if (old === body) {
      views[key] = sha(body);
      return;
    }
    if (old !== null && sha(old) !== existing[key]) {
      warnings.push({ page: key, reason: 'edited-view' });
      return;
    }
    writes.push({ key, body, old });
    views[key] = sha(body);
  };
  const index = [
    '# ' + say('내 업무', 'My work'),
    '',
    say(
      '여기서는 현황을 확인하고, 메모는 각 업무에서 편집하세요.',
      'Open a work note to edit your own notes. This index is generated.',
    ),
    '',
  ];
  for (const w of state.works) {
    const count = state.connections.filter((c) => c.works.includes(w.id)).length;
    const rules = state.rules.filter(
      (r) => r.works.includes(w.id) && r.active && (!r.expiry || Date.parse(r.expiry) > Date.now()),
    );
    const refs = state.libraries.filter((entry) => entry.work === w.id);
    const assigned = state.libraries.flatMap((lib) => lib.files.filter((f) => f.target === w.id && lib.work !== w.id));
    if (newIds.includes(w.id))
      writes.push({
        key: w.note,
        old: null,
        body: [
          '---',
          'work_id: ' + w.id,
          '---',
          '# ' + w.title,
          '',
          say(
            '이 업무에서 하고 싶은 일을 자유롭게 적어 보세요. 승인한 내용만 연결한 도구로 전달됩니다.',
            'Add notes here. Only approved instructions are handed to connected tools.',
          ),
          '',
          link(say('내 업무', 'My work'), 'Start.md', w.note),
          '',
        ].join('\n'),
      });
    index.push(
      '## ' + link(w.title, w.note),
      '',
      say('연결 ' + count + '개 · 기준 ' + rules.length + '개', 'Connections ' + count + ' · rules ' + rules.length),
    );
    for (const r of rules) index.push('- ' + flat(r.topic) + ' · v' + r.revision + '  ' + flat(r.text).slice(0, 130));
    for (const f of assigned) index.push('- ' + link(f.path, f.page));
    for (const ref of refs) index.push('- ' + link(l.refs + ' · ' + ref.id + ' (' + ref.files.length + ')', ref.index));
    index.push('');
  }
  if (state.questions.length)
    index.push(
      '## ' + say('판단 대기', 'Awaiting a decision') + ' (' + open.length + ')',
      '',
      ...open.map(
        (q) => '- ' + flat(q.topic) + ' · ' + q.work + ' · ' + (state.routes[q.work] ?? say('직접 검토', 'Owner')),
      ),
      '',
    );
  const sections = [];
  if (state.rules.length) {
    const describe = (r) => [
      '## ' + flat(r.topic) + ' · v' + r.revision,
      '',
      (r.active ? (r.expiry && Date.parse(r.expiry) <= Date.now() ? '⌛' : '✓') : '×') + ' ' + r.works.join(', '),
      '',
      ...String(r.text)
        .split('\n')
        .map((line) => '> ' + flat(line)),
      '',
      say('근거', 'Source') + ' · ' + flat(r.source ?? '—'),
      '',
      ...r.history.map((h) => '- v' + h.revision + '  ' + flat(h.text)),
      '',
    ];
    view(decisions, ['# ' + l.rules, '', ...state.rules.flatMap(describe)]);
    sections.push(link(l.rules, decisions));
    if (state.rules.some((r) => r.works.length > 1)) {
      view(shared, ['# ' + l.common, '', ...state.rules.filter((r) => r.works.length > 1).flatMap(describe)]);
      sections.push(link(l.common, shared));
    }
  }
  if (state.tasks.length) {
    index.push('## ' + l.health, '');
    const lines = ['# ' + l.health, ''];
    for (const w of state.works) {
      const tasks = state.tasks.filter((t) => t.work === w.id);
      if (!tasks.length) continue;
      const h = operate(state, 'health', { work: w.id });
      const detail = ko
        ? '통과 ' +
          h.passed +
          ' · 불일치 ' +
          h.failed +
          ' · 이전 기준 ' +
          (h.stale + h.superseded) +
          ' · 미검사 ' +
          h.unchecked +
          ' · 만료 ' +
          h.expired
        : 'Passed ' +
          h.passed +
          ' · failed ' +
          h.failed +
          ' · stale ' +
          (h.stale + h.superseded) +
          ' · unchecked ' +
          h.unchecked +
          ' · expired ' +
          h.expired;
      const feedback = ko
        ? '직접 검토 ' + h.reviewed + '건 · 다시 고친 결과 ' + h.corrected + '건'
        : 'Owner reviewed ' + h.reviewed + ' · corrected ' + h.corrected;
      index.push('- ' + link(w.title, checks) + ' · ' + detail + ' · ' + feedback);
      lines.push(
        '## ' + link(w.title, w.note, checks),
        '',
        detail,
        '',
        feedback,
        '',
        ...tasks
          .slice(-40)
          .reverse()
          .map(
            (t) => '- ' + flat(t.to) + ' · ' + t.status + (t.recheck ? ' → ' + t.recheck.status : '') + ' · ' + t.id,
          ),
        '',
      );
    }
    view(checks, lines);
    sections.push(link(l.health, checks));
  }
  view('Start.md', [...index, sections.join(' · ')]);
  state.views = views;
  return warnings;
}
