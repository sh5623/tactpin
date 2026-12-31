// A memo is private evidence. Only owner triage may open a proposal, and a
// separate resolve decides what, if anything, becomes part of a handoff.
import { randomUUID } from 'node:crypto';
import { audit } from './library.mjs';
import { operate } from './loop.mjs';
import { workBy } from './pages.mjs';
import { plainFile } from './projects.mjs';
import { scanLibrary, secretsIn } from './transfer.mjs';
import { digest, inside, locked, read, sha, stat } from './vault.mjs';

const day = 86400000;
const normalized = (value) => value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();
const owner = (input) => {
  if (input.by !== undefined || input.generation !== undefined) throw Error('Review the inbox as its local owner.');
};
function clean(value, limit, multiline = false) {
  if (typeof value !== 'string' || value.length > limit || !/[^\s\p{Cc}\p{Cf}]/u.test(value) ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value) || (!multiline && /[\r\n]/.test(value)))
    throw Error('Use plain, nonempty memo text within the size limit.');
  if (secretsIn(value.split(/\r?\n/)).length) throw Error('Remove possible credentials before continuing.');
  return value.trim().normalize().replace(/\r\n?/g, '\n');
}

// Wait only for contention while entering the device lock. An exception after
// entry may follow a completed write, so never replay the callback here.
export function withCaptureLock(device, run) {
  const deadline = performance.now() + 2000;
  let delay = 4, wait;
  for (;;) {
    let entered = false;
    try {
      return locked(device, () => {
        entered = true;
        return run();
      });
    } catch (e) {
      if (entered || e.code !== 'TACTPIN_BUSY') throw e;
      const left = deadline - performance.now();
      if (left <= 0) throw Object.assign(e, { retryable: true, retryAfterMs: 250 });
      // The engine is synchronous. Let other writers finish; jitter keeps
      // simultaneous processes from retrying on the same tick.
      wait ??= new Int32Array(new SharedArrayBuffer(4));
      Atomics.wait(wait, 0, 0, Math.min(left, delay * (1 + Math.random())));
      delay = Math.min(delay * 2, 64);
    }
  }
}

function captureKey(work, input) {
  if (input.requestId === undefined) return null;
  if (typeof input.requestId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(input.requestId))
    throw Error('Use a short, opaque request ID.');
  // Store only digests of the receipt identity and memo content.
  return {
    request: digest([work, input.by ?? null, input.generation ?? null, input.requestId]),
    payload: digest([input.text, input.topic, input.source]),
  };
}

export function capture(root, state, input, writes) {
  if (input.retain !== undefined) throw Error('Capture does not accept retain.');
  const work = workBy(state, input.work).id;
  const text = clean(input.text, 16384, true);
  const topic = input.topic === undefined ? undefined : clean(input.topic, 180);
  const source = input.source === undefined ? undefined : clean(input.source, 512);
  const key = captureKey(work, input);
  const records = (state.memos ??= []);
  const prior = key && records.find((m) => m.request === key.request);
  const status = 'pending';
  if (prior) {
    if (prior.payload !== key.payload)
      throw Object.assign(Error('Request ID already used with different memo content.'), {
        code: 'CAPTURE_ID_CONFLICT', retryable: false,
      });
    // Reuse the original receipt even after edits or owner triage. Never
    // overwrite a hand edit, reopen a review or resurrect a missing file.
    if (!prior.page.startsWith('Inbox/' + work + '/') || !plainFile(inside(root, prior.page)))
      throw Error('The original memo is unavailable. Review the inbox before retrying.');
    return { work, memo: prior.id, page: prior.page, status, duplicate: true };
  }
  const id = randomUUID(), createdAt = new Date().toISOString();
  const page = 'Inbox/' + work + '/' + createdAt.slice(0, 10) + '-' + id + '.md';
  const lines = ['---', 'work_id: ' + work, 'created: ' + createdAt];
  if (topic !== undefined) lines.push('topic: ' + JSON.stringify(topic));
  if (source !== undefined) lines.push('source: ' + JSON.stringify(source));
  const body = [...lines, '---', '', text, ''].join('\n');
  if (stat(inside(root, page))) throw Error('Memo path occupied. Retry capture.');
  writes.push({ key: page, body, old: null });
  records.push({ id, work, page, hash: sha(body), by: input.by ?? null, createdAt, status, ...key });
  return { work, memo: id, page, status, ...(key && { duplicate: false }) };
}

// Parse only our plain metadata. A file cannot assert who captured it or
// whether the owner has reviewed it, even if it contains a status field.
function describe(text) {
  const lines = text.split(/\r?\n/);
  const end = lines[0] === '---' ? lines.slice(1, 41).indexOf('---') + 1 : 0;
  const fields = {};
  if (end) for (const line of lines.slice(1, end)) {
    const pair = /^(work_id|topic|created|source):[ \t]*(.*)$/.exec(line);
    if (!pair) continue;
    let value = pair[2].trim();
    if (value.startsWith('"')) {
      try { value = JSON.parse(value); } catch { value = null; }
    }
    if (typeof value === 'string' && value.length <= 512 && !/[\x00-\x1f]/.test(value)) fields[pair[1]] = value;
  }
  return { ...fields, body: lines.slice(end ? end + 1 : 0).join('\n').trim() };
}

function inventory(root, state, work, issues) {
  const rows = [], records = state.memos ?? [];
  // Each new edition has a fresh folder, but the same source key. An
  // unchanged page keeps its review. A new digest or work reopens it.
  const identity = (page, imported) => imported ? imported.library + ':' + imported.key : page.normalize();
  const saved = new Map(records.map((m) => [identity(m.page, m.imported), m]));
  const seen = new Set();
  const works = new Set(state.works.map((w) => w.id));
  function add(page, raw, assigned, imported) {
    const key = identity(page, imported);
    const existing = saved.get(key);
    const fields = describe(raw);
    const scope = assigned ?? existing?.work ?? fields.work_id;
    if (work && scope && scope !== work) {
      if (existing) seen.add(existing.id);
      return;
    }
    if ((scope && !works.has(scope)) || (!imported && fields.work_id && fields.work_id !== scope)) {
      issues.push({ page, reason: 'work-mismatch' });
      return;
    }
    const id = existing?.id ?? digest(['inbox', key]);
    const hash = sha(raw);
    const edited = !!existing && (existing.hash !== hash || existing.work !== scope);
    const status = !existing || edited ? 'pending' : existing.status;
    const date = Date.parse(fields.created);
    const createdAt = existing?.createdAt ??
      (Number.isFinite(date) ? new Date(date).toISOString() : stat(inside(root, page)).mtime.toISOString());
    const memo = { memo: id, page, work: scope ?? null, status, hash, createdAt, edited,
      by: existing?.by ?? null, ...(fields.topic && { topic: fields.topic }),
      ...(existing?.question && { question: existing.question }), ...(imported && { imported }) };
    rows.push({ memo, body: fields.body, source: fields.source });
    seen.add(id);
  }
  const folder = inside(root, 'Inbox');
  if (stat(folder)) {
    const scan = scanLibrary(folder, 'generic');
    for (const row of scan.skipped) {
      if (['hidden', 'not-markdown'].includes(row.reason)) continue;
      if (work && row.path.includes('/') && row.path.split('/')[0] !== work) continue;
      const page = 'Inbox/' + row.path;
      // A reserved legacy tooling directory can also be a valid work ID.
      // Only scan that exact, registered folder, using the same link rules.
      if (row.reason === 'tooling' && works.has(row.path)) {
        const dir = inside(root, page);
        if (stat(dir + '/.git')) {
          issues.push({ page, reason: 'nested-repository' });
          continue;
        }
        const nested = scanLibrary(dir, 'generic');
        for (const f of nested.files) add(page + '/' + f.path, f.text, row.path);
        for (const f of nested.skipped) if (!['hidden', 'not-markdown'].includes(f.reason))
          issues.push({ page: page + '/' + f.path, reason: f.reason });
      } else issues.push({ page, reason: row.reason });
    }
    for (const f of scan.files) {
      if (f.path === 'README.md') continue;
      const parts = f.path.split('/');
      add('Inbox/' + f.path, f.text, parts.length > 1 ? parts[0] : undefined);
    }
  }
  for (const l of state.libraries) for (const f of l.files) {
    if (f.kind !== 'inbox' || /^inbox\/readme\.md$/i.test(f.path)) continue;
    const imported = { library: l.id, key: f.key };
    const scope = f.target || l.work;
    if (work && work !== scope) {
      const previous = saved.get(identity(f.page, imported));
      if (previous) seen.add(previous.id);
      continue;
    }
    let body;
    try {
      body = read(inside(root, f.page), 512 * 1024);
      if (sha(body) !== f.hash) throw Error('Source changed');
    } catch {
      issues.push({ page: f.page, reason: 'missing-or-changed' });
      continue;
    }
    add(f.page.normalize(), body, scope, imported);
  }
  for (const m of records)
    if ((!work || work === m.work) && !seen.has(m.id))
      issues.push({ memo: m.id, page: m.page, reason: 'missing-memo' });
  return rows;
}

export function triage(root, state, input) {
  owner(input);
  const work = workBy(state, input.work).id;
  const { choice } = input;
  const choices = { held: 'held', reviewed: 'reviewed', archive: 'archived', propose: 'proposed' };
  if (!Object.hasOwn(choices, choice) || typeof choice !== 'string') throw Error('Choose held, reviewed, archive or propose.');
  const entry = inventory(root, state, work, []).find(({ memo }) => memo.memo === input.memo);
  if (!entry) throw Error('Memo missing, withheld or outside this work.');
  const { memo, body } = entry;
  const status = choices[choice];
  const review = { ...memo, work, choice, text: body, source: entry.source };
  let proposed;
  if (choice === 'propose') {
    if (memo.imported) throw Error('Use adopt on reviewed source lines. Imported inbox entries keep all source restrictions.');
    if (!body || (memo.question && !memo.edited)) throw Error('Use a fresh memo or review the existing proposal.');
    const proposal = {
      work, topic: clean(input.topic ?? memo.topic, 180), text: clean(input.text, 16384, true),
      source: 'memo/' + memo.memo + '@' + memo.hash.slice(0, 12) +
        (input.source === undefined ? '' : ' · ' + clean(input.source, 512)),
      checks: input.checks, kind: input.kind ?? 'lesson', expiry: input.expiry,
    };
    if (secretsIn([JSON.stringify(proposal.checks ?? {})]).length) throw Error('Remove possible credentials from checks.');
    proposed = operate(state, 'propose', proposal);
    review.proposal = proposal;
  }
  const records = (state.memos ??= []);
  let record = records.find((m) => m.id === memo.memo);
  if (!record) {
    record = { id: memo.memo, page: memo.page, by: memo.by, createdAt: memo.createdAt };
    records.push(record);
  }
  if (memo.edited) delete record.question;
  Object.assign(record, { work, page: memo.page, imported: memo.imported, hash: memo.hash, status,
    reviewedAt: new Date().toISOString() });
  if (proposed) record.question = proposed.question;
  return { work, memo: memo.memo, status, ...proposed, review };
}

function inspectPages(root, state, work, issues, entries) {
  const selected = new Set(state.works.filter((w) => !work || work === w.id).map((w) => w.note.normalize()));
  const memos = new Set(entries.filter((e) => !e.memo.imported).map((e) => e.memo.page));
  // Use the existing bounded Markdown scanner so links resolve across Inbox
  // and Work, and hidden ledgers, linked files and code are never followed.
  try {
    const report = scanLibrary(root, 'generic');
    for (const { path: page, type: reason, line } of report.issues)
      if (selected.has(page) || memos.has(page)) issues.push({ page, reason, line });
    for (const { path: page, reason } of report.skipped)
      if (selected.has(page)) issues.push({ page, reason });
    if (report.omitted.issues) issues.push({ reason: 'incomplete-link-check', count: report.omitted.issues });
    for (const f of report.files) if (selected.delete(f.path)) {
      const updated = /^updated:[ \t]*(\d{4}-\d{2}-\d{2})/m.exec(f.text)?.[1];
      if (Date.now() - (updated ? Date.parse(updated) : stat(inside(root, f.path)).mtimeMs) > 60 * day)
        issues.push({ page: f.path, reason: 'review-age' });
      const verified = /^verified_at:[ \t]*(\d{4}-\d{2}-\d{2})/m.exec(f.text)?.[1];
      if (verified && Date.now() - Date.parse(verified) > 30 * day)
        issues.push({ page: f.path, reason: 'evidence-age' });
    }
    for (const page of selected) issues.push({ page, reason: 'missing-work-note' });
  } catch {
    issues.push({ reason: 'incomplete-link-check' });
  }
  for (const lib of state.libraries) {
    if (work && lib.work !== work && !lib.files.some((f) => f.target === work)) continue;
    const report = audit(root, state, { work: lib.work, library: lib.id });
    const keys = new Set(lib.files.filter((f) => !work || lib.work === work || f.target === work).map((f) => f.key));
    // Pending age belongs to the current triage status. The imported page
    // retains its original dates even after the owner archives it.
    for (const issue of report.issues)
      if (issue.reason !== 'pending-age' && (!issue.key || keys.has(issue.key))) issues.push({ library: lib.id, ...issue });
  }
}

export function weekly(root, state, input = {}) {
  owner(input);
  const work = input.work === undefined ? undefined : workBy(state, input.work).id;
  const issues = [];
  const entries = inventory(root, state, work, issues).filter((e) => !work || e.memo.work === work);
  inspectPages(root, state, work, issues, entries);
  const counts = { total: entries.length, pending: 0, held: 0, archived: 0, reviewed: 0, proposed: 0 };
  const byText = new Map(), byTopic = new Map();
  const health = state.works.filter((w) => !work || w.id === work).map((w) => operate(state, 'health', { work: w.id }));
  for (const h of health) {
    if (h.unchecked) issues.push({ work: h.work, reason: 'unchecked-tasks', count: h.unchecked });
    if (h.blocked) issues.push({ work: h.work, reason: 'repeat-failure' });
    for (const r of state.rules.filter((row) => row.active && row.works.includes(h.work))) {
      const where = { work: h.work, rule: r.id };
      if (r.expiry && Date.parse(r.expiry) <= Date.now()) {
        issues.push({ ...where, reason: 'expired' });
        continue;
      }
      if (!r.checks) issues.push({ ...where, reason: 'missing-checks' });
      if (Date.now() - Date.parse(r.changedAt) > (r.kind === 'fact' ? 30 : 60) * day)
        issues.push({ ...where, reason: 'review-age' });
      byTopic.set(h.work + '/' + normalized(r.topic), { text: normalized(r.text), rule: r.id });
    }
  }
  for (const { memo, body } of entries) {
    counts[memo.status]++;
    const flag = (reason, detail) => issues.push({ work: memo.work, memo: memo.memo, reason, ...detail });
    if (memo.edited) flag('edited-memo');
    if (!memo.work) flag('choose-work');
    if (memo.status !== 'pending' && memo.status !== 'held') continue;
    if (Date.now() - Date.parse(memo.createdAt) > 7 * day) flag('pending-age');
    const text = normalized(body);
    if (!text) { flag('empty-memo'); continue; }
    const key = memo.work + '/' + sha(text);
    if (byText.has(key)) flag('duplicate-memo', { other: byText.get(key) });
    else byText.set(key, memo.memo);
    if (!memo.topic) continue;
    const topic = memo.work + '/' + normalized(memo.topic);
    const prior = byTopic.get(topic);
    if (prior && prior.text !== text)
      flag('possible-contradiction', prior.rule ? { rule: prior.rule } : { other: prior.memo });
    else if (!prior) byTopic.set(topic, { text, memo: memo.memo });
  }
  return { work, memos: entries.map((e) => e.memo), counts, issues, health };
}
