// Owner diagnostics stay local. Activity counters never receive output, paths,
// account data, session IDs or prompts. Cases and their results are separate
// from live work, so a rehearsal cannot change health, decisions or queues.
import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { join } from 'node:path';
import { digest, inside, make, read, safeDir, sha, stat } from './vault.mjs';
import { labels, workBy } from './pages.mjs';
import { operate } from './loop.mjs';
import { validId } from './projects.mjs';
import { evaluate, validateChecks } from './evaluate.mjs';
import { scanLibrary, secretsIn } from './transfer.mjs';

function owner(input, fields) {
  if (Object.keys(input).some((k) => !fields.includes(k)))
    throw Error('Use this action as the local owner with only the documented fields.');
}
const day = 86400000;
const utc = (at) => new Date(at).toISOString().slice(0, 10);
const normalize = (text) => text.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();

// Fixed-size, append-only records let concurrent readers log events without
// acquiring the writer lock. A damaged row makes the report incomplete.
const events = ['context', 'hook', 'sources', 'ack', 'delegate', 'verify'];
const counters = () => Object.fromEntries(events.map((key) => [key, 0]));
const maxRows = 50000;
const recordSize = 34;
const scopeKey = (d, work) => digest([d.device, work]).slice(0, 32);

function activityFolder(d) {
  const folder = join(d.device, 'usage');
  safeDir(folder);
  const info = stat(folder);
  if (info && (info.uid !== process.getuid() || info.mode & 0o077))
    throw Error('Review private usage directory permissions.');
  return folder;
}

function activityFile(file, writing, fn) {
  const flags = writing ? constants.O_APPEND | constants.O_CREAT | constants.O_WRONLY : constants.O_RDONLY;
  const fd = openSync(file, flags | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.uid !== process.getuid() || info.nlink !== 1 || info.mode & 0o077)
      throw Error('Unexpected usage file.');
    return fn(fd, info);
  } finally {
    closeSync(fd);
  }
}

export function recordUsage(d, action, work) {
  const code = events.indexOf(action);
  if (code < 0 || !validId(work)) return;
  try {
    const folder = activityFolder(d);
    make(folder);
    const today = Date.now();
    const created = activityFile(join(folder, utc(today) + '.counts'), true, (fd, info) => {
      if (info.size < recordSize * maxRows) writeSync(fd, code + scopeKey(d, work) + '\n');
      return info.size === 0;
    });
    if (created) {
      const cutoff = utc(today - 89 * day);
      for (const name of readdirSync(folder)) {
        if (!/^\d{4}-\d\d-\d\d\.counts$/.test(name) || name.slice(0, 10) >= cutoff) continue;
        const file = join(folder, name);
        const info = stat(file);
        if (info?.isFile() && info.nlink === 1 && info.uid === process.getuid() && !(info.mode & 0o077))
          unlinkSync(file);
      }
    }
  } catch {
    /* An optional usage counter must never interrupt the actual work. */
  }
}

function parseDay(value) {
  const t = typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) ? Date.parse(value) : NaN;
  if (!Number.isFinite(t) || utc(t) !== value) throw Error('Use a real UTC day in YYYY-MM-DD format.');
  return t;
}

export function usage(d, state, input) {
  owner(input, ['work', 'since', 'until']);
  const work = input.work === undefined ? undefined : workBy(state, input.work).id;
  const today = parseDay(utc(Date.now()));
  const until = input.until === undefined ? today : parseDay(input.until);
  const since = input.since === undefined ? Math.max(today - 89 * day, until - 6 * day) : parseDay(input.since);
  if (since > until || until > today || since < today - 89 * day)
    throw Error('Select days in the last 90 UTC days, inclusive.');
  const totals = counters(),
    days = [];
  const match = work && scopeKey(d, work);
  const folder = activityFolder(d);
  let incomplete = false;
  for (let t = since; t <= until; t += day) {
    const date = utc(t),
      counts = counters();
    const path = join(folder, date + '.counts');
    if (stat(path)) {
      try {
        activityFile(path, false, (fd, info) => {
          if (info.size >= maxRows * recordSize) incomplete = true;
          if (info.size > (maxRows + 1024) * recordSize) return;
          const data = readFileSync(fd, 'utf8');
          for (let i = 0; i < data.length; i += recordSize) {
            const row = data.slice(i, i + recordSize);
            if (!/^[0-5][a-f0-9]{32}\n$/.test(row)) {
              incomplete = true;
              continue;
            }
            if (match && row.slice(1, -1) !== match) continue;
            const event = events[Number(row[0])];
            totals[event]++;
            counts[event]++;
          }
        });
      } catch {
        incomplete = true;
      }
    }
    days.push({ date, ...counts });
  }
  return { work, since: utc(since), until: utc(until), totals, days, incomplete };
}

// Start with the same checks used by weekly. Add editable document, archive,
// and rule checks without returning a source line or any machine-local path.
export function lint(root, state, input, weekly) {
  owner(input, ['work']);
  const { work } = input;
  if (work !== undefined) workBy(state, work);
  const issues = [],
    seen = new Set(),
    byReason = new Map();
  let total = 0;
  const add = (issue) => {
    if (work && issue.work && issue.work !== work) return;
    if (work && issue.works) {
      if (!issue.works.includes(work)) return;
      const { works, ...rest } = issue;
      issue = { ...rest, work };
    }
    const { reason, page, line, work: scope, key, library, memo, rule, other, connection, section } = issue;
    // Line-by-line findings are unique by construction. Retain only the
    // result window, even when a very long Markdown table contains many repeats.
    if (!page || !['long-line', 'repeated-line', 'invalid-date'].includes(reason)) {
      const id = JSON.stringify([reason, page, line, scope, key, library, memo, rule, other, connection, section]);
      if (seen.has(id)) return;
      seen.add(id);
    }
    total++;
    if (issues.length < 1000) issues.push(issue);
    byReason.set(reason, (byReason.get(reason) ?? 0) + 1);
  };

  const pages = new Set(state.works.filter((w) => !work || w.id === work).map((w) => w.note.normalize()));
  const selected = new Set(),
    selectedPaths = new Set(),
    selectedLibraries = new Set();
  for (const lib of state.libraries) {
    const docs = lib.files.filter(
      (f) =>
        !work ||
        work === (f.target ?? lib.work) ||
        f.related?.includes(work) ||
        state.projection?.status.some(
          (row) => row.library === lib.id && row.key === f.key && row.works.includes(work),
        ),
    );
    if (!docs.length && work) continue;
    selectedLibraries.add(lib.id);
    for (const f of docs) {
      selected.add(lib.id + '/' + f.key);
      selectedPaths.add(lib.id + '/' + f.path);
      if (!f.mode || f.pendingReview) add({ library: lib.id, key: f.key, reason: 'unreviewed-source' });
      if (f.mode === 'candidate') add({ library: lib.id, key: f.key, reason: 'candidate-source' });
    }
    for (const edition of [...(lib.editions ?? []), lib]) {
      const ok = (file, hash) => {
        try {
          return sha(read(inside(root, file))) === hash;
        } catch {
          return false;
        }
      };
      if (edition.indexHash && !ok(edition.index, edition.indexHash))
        add({ library: lib.id, page: edition.index, reason: 'archive-index-changed' });
      if (edition === lib) {
        // Weekly covers the owning and assigned work, but a related work
        // can also be reading the same source through a shared document.
        if (work && work !== lib.work)
          for (const f of docs)
            if (f.target !== work && !ok(f.page, f.hash))
              add({ library: lib.id, key: f.key, reason: 'missing-or-changed' });
      } else
        for (const f of edition.files)
          if ((!work || selected.has(lib.id + '/' + f.key)) && !ok(f.page, f.hash))
            add({ library: lib.id, key: f.key, page: f.page, reason: 'archive-history-changed' });
    }
  }
  for (const issue of weekly.issues) {
    if (work && issue.library) {
      if (!selectedLibraries.has(issue.library)) continue;
      const prefix = issue.library + '/';
      if (issue.key && !selected.has(prefix + issue.key)) continue;
      if (issue.path && !selectedPaths.has(prefix + issue.path)) continue;
      if (issue.other && !selected.has(prefix + issue.other)) continue;
    }
    add(issue);
  }
  for (const doc of state.documents ?? [])
    if (!work || selected.has(doc.library + '/' + doc.key)) pages.add(doc.page.normalize());
  for (const m of weekly.memos) if (!m.imported) pages.add(m.page.normalize());

  const folders = labels(state);
  const belongs = (name) =>
    pages.has(name) ||
    (!work &&
      [folders.work, folders.common, 'Inbox'].some((folder) => name === folder || name.startsWith(folder + '/')));
  // The same welcome paragraph is seeded in each new work note.
  const welcome = new Set([
    'Add notes here. Only approved instructions are handed to connected tools.',
    '이 업무에서 하고 싶은 일을 자유롭게 적어 보세요. 승인한 내용만 연결한 도구로 전달됩니다.',
  ]);
  const lines = new Map();
  let scanned = 0;
  try {
    const scan = scanLibrary(root, 'generic');
    for (const row of scan.skipped) {
      if (belongs(row.path) && !['hidden', 'not-markdown'].includes(row.reason))
        add({ page: row.path, reason: row.reason });
    }
    for (const row of scan.issues) {
      if (belongs(row.path)) add({ page: row.path, line: row.line, reason: row.type });
    }
    if (scan.omitted.issues) add({ reason: 'incomplete-link-check', count: scan.omitted.issues });
    for (const file of scan.files) {
      if (!belongs(file.path)) continue;
      pages.delete(file.path);
      scanned++;
      if (state.views?.[file.path]) {
        if (state.views[file.path] !== file.hash) add({ page: file.path, reason: 'edited-view' });
        continue;
      }
      const rows = file.text.split(/\r?\n/);
      const point = (reason, line) => add({ page: file.path, reason, line });
      if (file.bytes > 65536 || rows.length > 500) point('large-page');
      const meta = rows[0] === '---' ? rows.indexOf('---', 1) : -1;
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (i <= meta) {
          const m = /^(updated|verified_at):\s*(\d{4}-\d\d-\d\d)/.exec(row);
          if (m) {
            const verified = m[1] === 'verified_at';
            const time = Date.parse(m[2]);
            if (!Number.isFinite(time) || utc(time) !== m[2]) point('invalid-date', i + 1);
            else if (Date.now() - time > day * (verified ? 30 : 60))
              point(verified ? 'evidence-age' : 'review-age');
          }
          continue;
        }
        if (row.length > 600 && [...row].length > 600) point('long-line', i + 1);
        const value = normalize(row);
        if (welcome.has(row) || value.length < 32 || /^(?:#|\||<!--)/.test(value)) continue;
        const key = sha(value);
        if (lines.has(key)) add({ page: file.path, line: i + 1, reason: 'repeated-line', other: lines.get(key) });
        else if (lines.size < 50000) lines.set(key, { page: file.path, line: i + 1 });
        else add({ reason: 'incomplete-line-check' });
      }
    }
    for (const page of pages) add({ page, reason: 'missing-or-unreadable-page' });
  } catch {
    add({ reason: 'incomplete-document-scan' });
  }

  const rules = new Map();
  for (const r of state.projection?.rules ?? state.rules) {
    if (!r.active || (work && !r.works.includes(work))) continue;
    const key = sha(normalize(r.text));
    if (rules.has(key)) add({ rule: r.id, reason: 'duplicate-rule', other: rules.get(key) });
    else rules.set(key, r.id);
    if (['fact', 'lesson'].includes(r.kind) && (!r.source || r.source === 'owner' || r.source === 'agent'))
      add({ rule: r.id, reason: 'missing-evidence' });
  }
  return {
    work,
    ok: total === 0,
    scanned,
    total,
    truncated: total - issues.length,
    counts: Object.fromEntries(byReason),
    issues,
  };
}

// Owner-only evaluation. No answer key is exported into a handoff, MCP or
// generated pages. The receipt binds both question text and grading checks
// to the exact work revision. A stale report cannot pass as current.
function suite(state, work) {
  workBy(state, work);
  return state.caseSuites?.find((s) => s.work === work);
}

export function setCases(state, input) {
  owner(input, ['work', 'cases', 'revoke']);
  const { work, cases } = input;
  const existing = suite(state, work);
  if (input.revoke === true) {
    if (cases !== undefined || !existing) throw Error('Choose an existing case suite to remove.');
    state.caseSuites = state.caseSuites.filter((s) => s !== existing);
    return { work, revoked: true, previous: existing.cases.length };
  }
  if (
    input.revoke !== undefined ||
    !Array.isArray(cases) ||
    !cases.length ||
    cases.length > 100 ||
    new Set(cases.map((row) => row?.id)).size !== cases.length
  )
    throw Error('Provide one to 100 distinct evaluation cases.');
  const rows = cases.map((row) => {
    if (
      !row ||
      !validId(row.id) ||
      Object.keys(row).some((k) => !['id', 'question', 'checks'].includes(k)) ||
      typeof row.question !== 'string' ||
      !row.question.trim() ||
      row.question.length > 4096
    )
      throw Error('A test needs a short case ID, question and checks.');
    const checks = validateChecks(row.checks);
    const question = row.question.trim();
    if (secretsIn(question.split(/\r?\n/)).length || secretsIn([JSON.stringify(checks)]).length)
      throw Error('Remove possible credentials from the private case suite.');
    return { id: row.id, question, checks };
  });
  if (Buffer.byteLength(JSON.stringify(rows)) > 256 * 1024) throw Error('Split this large evaluation suite.');
  const next = { work, cases: rows, generation: digest([state.id, state.sequence, work, rows]) };
  if (existing) Object.assign(existing, next);
  else (state.caseSuites ??= []).push(next);
  return { work, cases: rows, replacing: !!existing };
}

function paper(state, work) {
  const selected = suite(state, work);
  if (!selected) throw Error('Register a case suite for this work first.');
  const ctx = operate(state, 'context', { work });
  const revision = digest([work, ctx.revision, selected.generation, selected.cases]);
  return { work, revision, selected, blocked: !!ctx.blocked };
}

export function evaluateCases(state, input) {
  owner(input, ['work', 'history']);
  const { work } = input;
  workBy(state, work);
  if (input.history === true) {
    const current = suite(state, work) ? paper(state, work) : null;
    return {
      work,
      runs: (state.caseResults ?? [])
        .filter((r) => r.work === work)
        .map((r) => ({
          ...r,
          current: !!current && !current.blocked && current.revision === r.revision,
        })),
    };
  }
  if (input.history !== undefined && input.history !== false) throw Error('Use history true or false.');
  const { revision, selected, blocked } = paper(state, work);
  if (blocked) throw Error('Resolve blocked guidance before starting an evaluation.');
  return { work, revision, questions: selected.cases.map(({ id, question }) => ({ id, question })) };
}

export function scoreCases(state, input) {
  owner(input, ['work', 'revision', 'answers']);
  const { work, answers } = input;
  const { revision, selected, blocked } = paper(state, work);
  if (blocked || input.revision !== revision) throw Error('Stale evaluation. Fetch the latest questions first.');
  if (
    !Array.isArray(answers) ||
    answers.length !== selected.cases.length ||
    new Set(answers.map((a) => a?.id)).size !== answers.length
  )
    throw Error('Answer every case once.');
  const results = selected.cases.map(({ id, checks }) => {
    const answer = answers.find((a) => a?.id === id);
    if (
      !answer ||
      Object.keys(answer).some((k) => !['id', 'output'].includes(k)) ||
      typeof answer.output !== 'string' ||
      !answer.output.trim() ||
      Buffer.byteLength(answer.output) > 65536
    )
      throw Error('Provide one nonempty answer of at most 64 KiB for each case.');
    return { id, ...evaluate(checks, answer.output) };
  });
  const passed = results.filter((r) => r.ok).length;
  const result = { work, revision, passed, failed: results.length - passed, results };
  const saved = (state.caseResults ?? []).filter((row) => row.work === work);
  state.caseResults = (state.caseResults ?? [])
    .filter((row) => row.work !== work)
    .concat(saved.slice(-49), { ...result, checkedAt: new Date().toISOString() });
  return { result, review: result };
}
