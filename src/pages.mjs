import { readdirSync } from 'node:fs';
import { relative, dirname, join } from 'node:path';
import { operate } from './loop.mjs';
import { validId, plainFile } from './projects.mjs';
import { inside, sha, stat, read } from './vault.mjs';

export function labels(state) {
  return state.layout === 'legacy-ko'
    ? { work: '업무', log: '기록', common: '공통', health: '검진', rules: '결정', refs: '자료' }
    : { work: 'Work', log: 'Records', common: 'Shared', health: 'Checks', rules: 'Decisions', refs: 'Sources' };
}
// Folder names stay stable when the display language changes. Preserve imported source paths verbatim.
const groupNames = new Map(
  Object.entries({
    개발: 'Development',
    운영: 'Operations',
    '업무 관리': 'Management',
    공통: 'Shared',
    디자인: 'Design',
    기획: 'Planning',
    프로젝트: 'Projects',
    개인: 'Personal',
    보고: 'Reporting',
    관리: 'Management',
    제품: 'Product',
    문서: 'Documents',
    기술: 'Engineering',
    업무: 'Work',
  }),
);
export function groupFolder(group) {
  if (!group) return '';
  if (/^[A-Za-z0-9][A-Za-z0-9 _-]*$/.test(group)) return group;
  return groupNames.get(group.normalize()) ?? 'Group-' + sha(group.normalize()).slice(0, 10);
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
  const note = join(labels(state).work, groupFolder(group), title + '.md');
  if (state.works.some((w) => w.note.normalize().toLowerCase() === note.normalize().toLowerCase()))
    throw Error('A work note with that title exists.');
  state.works.push({ id, title, note, ...(group ? { group } : {}) });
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
  const inbox = 'Inbox/README.md';
  view(inbox, [
    '# ' + say('받은 메모', 'Inbox'),
    '',
    link(say('내 업무', 'Start'), 'Start.md', inbox),
    '',
    say(
      '업무 ID에 해당하는 하위 폴더에 Markdown 메모를 남기세요. 예를 들어 첫 번째 업무의 메모는 아래에 둡니다.',
      'Save a Markdown note under the work ID. For the first work use this path.',
    ),
    '',
    '\u0060Inbox/' + state.works[0].id + '/note.md\u0060',
    '',
    say(
      '주간 정리 때 근거를 확인합니다. 승인 전 메모는 업무 지침에 포함되지 않습니다.',
      'Review the evidence each week. A private memo stays out of guidance until approved.',
    ),
    '',
  ]);
  index.push(
    '- ' +
      link(say('받은 메모', 'Inbox'), inbox) +
      ' · ' +
      say('메모를 모으고 주간 검토에서 정리하세요.', 'Collect notes for weekly review.'),
    '',
  );
  const editing = state.documents ?? [];
  const native = (lib, key) => editing.find((d) => d.library === lib && d.key === key);
  const sourcePage = (lib, key) =>
    native(lib, key)?.page ?? state.libraries.find((l) => l.id === lib)?.files.find((f) => f.key === key)?.page;
  const scopedGrants = (state.projection ?? state).grants;
  const rulePage = (r) => editing.find((d) => d.sections.some((b) => b.rules.includes(r.id)))?.page;
  if (editing.length) {
    index.push(
      '## ' + say('여기에서 수정하세요', 'Edit your knowledge here'),
      '',
      say(
        '아래 문서가 현재 편집 원본입니다. Sources는 이전 당시 원문을 보관합니다.',
        'Edit these documents. Sources keeps the original import.',
      ),
      '',
    );
    for (const doc of editing)
      index.push(
        '- ' +
          link(doc.original, doc.page) +
          ' · ' +
          doc.sections.length +
          say('개 공유 구간', ' selected sections'),
      );
    index.push('');
  }
  const reviewed = state.libraries.filter((ref) => ref.organized);
  const placement = (ref) =>
    l.log + '/' + (state.layout === 'legacy-ko' ? '이전 검토' : 'Migration') + '-' + ref.id + '.md';
  const type = (mode) =>
    ko
      ? {
          decision: '판단 기준',
          reference: '참고',
          candidate: '검토 후보',
          procedure: '절차',
          archive: '보관',
          case: '검진 전용',
          private: '소유자 전용',
        }[mode]
      : mode;
  const labelsById = new Map(state.works.map((w) => [w.id, w.title]));
  for (const ref of reviewed) {
    const page = placement(ref),
      rows = [
        '# ' + say('이전 검토', 'Migration review') + ' · ' + ref.id,
        '',
        link(say('내 업무', 'Start'), 'Start.md', page),
        '',
        say(
          '문서 배치는 발행 승인이 아닙니다. 원문은 보존되며, 다른 업무에서의 참조는 소유자에게만 표시됩니다.',
          'Placement does not share these pages with agents. Related work links are for owner navigation.',
        ),
        '',
      ];
    const evidence = (proof) => {
      const doc = proof && ref.files.find((f) => f.path === proof.path);
      return doc ? ' · ' + link(say('근거', 'Evidence') + ' ' + doc.key + ' / ' + proof.line, doc.page, page) : '';
    };
    const actions = {
      mask: '경로 가림',
      example: '예시 또는 상대 경로',
      segment: '구간별 검토',
      hold: '전달 보류',
      supported: '교차 근거 확인',
    };
    const risks = { 'local-path': '경로', 'large-page': '장문', 'check-evidence': '근거' };
    for (const w of state.works) {
      const files = ref.files.filter((f) => f.target === w.id);
      if (!files.length) continue;
      rows.push('## ' + link(w.title, w.note, page) + ' (' + files.length + ')', '');
      for (const f of files) {
        rows.push(
          '### ' + f.key + ' · ' + link(f.path, f.page, page),
          '',
          '**' + type(f.mode) + '** · ' + flat(f.reason),
          '',
        );
        if (f.pendingReview) rows.push(say('새 판 검토 대기', 'Review this edition before sharing.'), '');
        if (f.related?.length)
          rows.push(
            say('함께 보는 업무', 'Related work') +
              ' · ' +
              f.related.map((id) => flat(labelsById.get(id))).join(', '),
            '',
          );
        for (const r of f.reviews ?? [])
          rows.push(
            '- ' +
              (ko ? risks[r.reason] : r.reason) +
              ' · ' +
              (ko ? actions[r.action] : r.action) +
              ' · ' +
              (r.locations.join(', ') || say('문서 전체', 'document')) +
              ' — ' +
              flat(r.note) +
              evidence(r.evidence),
          );
        for (const h of f.holds ?? [])
          rows.push(
            '- ' +
              say('전달 보류', 'Withheld') +
              ' · ' +
              h.first +
              '–' +
              h.last +
              ' — ' +
              flat(h.note) +
              evidence(h.evidence),
          );
        rows.push('');
      }
    }
    view(page, rows);
    index.push(
      '- ' +
        link(say('이전 검토', 'Migration review') + ' · ' + ref.id, page) +
        ' · ' +
        ref.files.length +
        say('개 문서', ' documents'),
      '',
    );
  }
  for (const w of state.works) {
    const count = state.connections.filter((c) => c.works.includes(w.id)).length;
    const rules = (state.projection ?? state).rules.filter(
      (r) => r.works.includes(w.id) && r.active && (!r.expiry || Date.parse(r.expiry) > Date.now()),
    );
    const refs = state.libraries.filter((entry) => entry.work === w.id);
    const assigned = state.libraries.flatMap((lib) =>
      lib.files.filter((f) => f.target === w.id && lib.work !== w.id),
    );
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
      say(
        '연결 ' + count + '개 · 기준 ' + rules.length + '개',
        'Connections ' + count + ' · rules ' + rules.length,
      ),
    );
    const ownedDocs = editing.filter(
      (d) => state.libraries.find((l) => l.id === d.library)?.files.find((f) => f.key === d.key)?.target === w.id,
    );
    for (const doc of ownedDocs) index.push('- ' + say('편집', 'Edit') + ' · ' + link(doc.original, doc.page));
    const blocks = (state.live ?? []).filter((d) => d.work === w.id);
    if (blocks.length)
      index.push(
        '',
        '**' + say('저장 후 공유하는 구간', 'Shared on the next read') + '**',
        '',
        ...blocks.map(
          (d) =>
            '- ' +
            link(d.title, w.note) +
            ' · `' +
            d.id +
            '` · ' +
            (d.kind === 'choice' ? say('승인한 선택지', 'Approved choices') : say('참고', 'Reference')),
        ),
        '',
      );
    const guide = state.guides?.find((g) => g.work === w.id);
    if (guide) {
      index.push('', '**' + say('이 업무에서 열 자료', 'What to open') + '**', '');
      for (const item of guide.items) {
        const page = item.live
          ? blocks.some((x) => x.id === item.live) && w.note
          : scopedGrants.some((g) => g.work === w.id && g.library === item.library && g.key === item.key) &&
            sourcePage(item.library, item.key);
        index.push(
          '- ' +
            flat(item.task) +
            ' → ' +
            (page ? link(item.title, page) : say('자료 확인 필요', 'Review this source')),
        );
      }
      for (const text of guide.required) index.push('- ' + say('필수', 'Required') + ' · ' + flat(text));
      for (const id of guide.requiredRules)
        index.push(
          '- ' +
            say('필수', 'Required') +
            ' · ' +
            flat(rules.find((r) => r.id === id)?.topic ?? say('확인 전 중지', 'Paused for review')),
        );
      index.push('');
    }
    for (const r of rules)
      index.push(
        '- ' +
          (rulePage(r)
            ? link(r.topic, rulePage(r))
            : flat(r.topic) + ' · v' + r.revision + '  ' + flat(r.text).slice(0, 130)),
      );
    const scoped = scopedGrants.filter((g) => g.work === w.id);
    for (const grant of scoped) {
      const doc = state.libraries.find((lib) => lib.id === grant.library)?.files.find((f) => f.key === grant.key);
      if (doc)
        index.push('- ' + say('참고', 'Reference') + ' · ' + link(doc.path, sourcePage(grant.library, grant.key)));
    }
    for (const f of assigned.filter((f) => !f.mode)) index.push('- ' + link(f.path, f.page));
    for (const ref of reviewed) {
      const direct = ref.files.filter((f) => f.target === w.id).length;
      const related = ref.files.filter((f) => f.related?.includes(w.id)).length;
      if (direct || related)
        index.push(
          '- ' +
            link(
              say(
                '배정 ' + direct + '개 · 관련 ' + related + '개',
                'Assigned ' + direct + ' · related ' + related,
              ),
              placement(ref),
            ),
        );
    }
    for (const ref of refs)
      index.push('- ' + link(l.refs + ' · ' + ref.id + ' (' + ref.files.length + ')', ref.index));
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
      ...(rulePage(r)
        ? [link(say('편집 원문 열기', 'Open current document'), rulePage(r), decisions)]
        : String(r.text)
            .split('\n')
            .map((line) => '> ' + flat(line))),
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
            (t) =>
              '- ' + flat(t.to) + ' · ' + t.status + (t.recheck ? ' → ' + t.recheck.status : '') + ' · ' + t.id,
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
