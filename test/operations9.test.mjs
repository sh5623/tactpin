import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { command, mcpCall } from '../src/engine.mjs';

const read = (file) => readFileSync(file, 'utf8');
const put = (file, text) => {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, text, { mode: 0o600 });
};
const work = 'weekly';
const first = { work };
const other = { work: 'release' };
function fixture(t) {
  const base = mkdtempSync(join(realpathSync(tmpdir()), 'operations-'));
  t.after(() => rmSync(base, { force: true, recursive: true }));
  const home = join(base, 'home');
  const owner = (home) => {
    mkdirSync(home, { mode: 0o700 });
    const run = (action, input = {}) => command(home, action, input);
    const apply = (action, input = {}) => {
      const p = run(action, input);
      assert(p.preview && p.confirm);
      return run(action, { ...input, confirm: p.confirm });
    };
    return { run, apply };
  };
  const { run, apply } = owner(home);
  const {
    root,
    runtime,
    connection: c,
  } = apply('start', { work, host: 'local', id: 'bot', title: 'Meeting notes' });
  const auth = { work, by: c.id, generation: c.generation };
  apply('work', { ...other, title: 'Publishing' });
  const ledger = join(root, '.tactpin/state.json');
  const counts = join(home, '.local/share/tactpin/personal/usage');
  const cli = (action, input = {}) =>
    JSON.parse(
      execFileSync(process.execPath, [runtime, action], {
        cwd: home,
        env: { HOME: home, PATH: process.env.PATH },
        input: JSON.stringify(input),
      }),
    );
  return { base, home, root, runtime, run, apply, cli, owner, auth, ledger, counts };
}

test('lint checks active notes, shared pages, old memos and pending archives without changing or returning text', (t) => {
  const { base, root, run, apply, cli, ledger } = fixture(t);
  assert.equal(run('lint').ok, true);
  const current = run('status').works.find((r) => r.id === work);
  const content = 'The attached report should lead with failed shipments.';
  const primary = join(root, current.note);
  put(
    primary,
    read(primary).replace('work_id: weekly', 'work_id: weekly\nupdated: 2011-01-01\nverified_at: 2012-01-01') +
      '\n' +
      content +
      '\n[[No such note]]\n',
  );
  put(join(root, 'Shared/Manual.md'), content + '\n[missing](not-here.md)\n');
  put(join(root, 'Inbox/weekly/pending.md'), '---\ncreated: 2001-01-01\n---\nNeeds review.');
  put(join(root, 'Inbox/release/other.md'), '---\ncreated: 2001-01-01\n---\nPrivate to the second job.');
  const archive = join(base, 'prior');
  put(join(archive, 'past.md'), 'Former directions.');
  apply('import', { ...first, library: 'prior', from: archive, format: 'generic' });
  put(join(root, 'Sources/prior/past.md'), 'Edited outside Tactpin.');
  put(join(root, 'Sources/prior/_index.md'), 'Edited index.');
  const snapshot = read(ledger);
  const all = cli('lint');
  const reasons = all.issues.map((i) => i.reason);
  assert(!all.ok);
  assert.equal(all.total, all.issues.length);
  for (const reason of [
    'broken-link',
    'repeated-line',
    'pending-age',
    'unreviewed-source',
    'missing-or-changed',
    'archive-index-changed',
    'review-age',
    'evidence-age',
  ])
    assert(reasons.includes(reason), reason);
  assert(all.issues.some((r) => r.page === 'Shared/Manual.md' && r.reason === 'broken-link'));
  const scoped = run('lint', other);
  assert(
    !scoped.issues.some(
      (i) => i.library === 'prior' || i.page === current.note || (i.work && i.work !== other.work),
    ),
  );
  assert(!JSON.stringify(all).includes(content));
  assert.equal(read(ledger), snapshot);
});

test('scoped diagnostics distinguish the owning library from the work a document was assigned to', (t) => {
  const { run, apply, root, base } = fixture(t);
  const from = join(base, 'guide');
  const lib = { work, library: 'prior' };
  put(join(from, 'manual.md'), 'Manual.\n');
  put(join(from, 'notes.md'), 'Notes.\n');
  apply('import', { ...lib, from, format: 'generic' });
  const rows = run('coverage', lib).records;
  const [assigned, local] = rows;
  apply('organize', {
    ...lib,
    entries: rows.map(({ path, hash, key }) => ({
      path,
      hash,
      target: key === assigned.key ? other.work : work,
      reason: 'Use only within the selected work.',
      mode: 'reference',
    })),
  });
  apply('make-editable', lib);
  const { documents } = run('documents', lib);
  for (const doc of documents) put(join(root, doc.page), '[[Missing note]]\n');
  for (const [input, selected, hidden] of [
    [first, local, assigned],
    [other, assigned, local],
  ]) {
    const report = JSON.stringify(run('lint', input));
    assert(report.includes(selected.path));
    assert(!report.includes(hidden.path));
  }
});

test('lint counts repeated lines beyond the display limit', (t) => {
  const { run, root } = fixture(t);
  put(join(root, 'Shared', 'bulk.md'), 'A repeated sentence with enough detail to be useful.\n'.repeat(1041));
  const report = run('lint');
  assert.equal(report.issues.length, 1000);
  assert.equal(report.counts['repeated-line'], 1040);
  assert.equal(report.truncated, report.total - 1000);
});

test('lint reports duplicate active rules and missing evidence independently of task state', (t) => {
  const { run, apply } = fixture(t);
  const message = 'Keep the ending task in view.';
  for (const topic of ['Order', 'Format']) {
    const proposal = run('propose', { work, topic, kind: 'lesson', text: message });
    apply('resolve', { work, choice: 'always', question: proposal.question, proposal: proposal.proposal });
  }
  const report = run('lint', first);
  assert(report.issues.some((i) => i.reason === 'duplicate-rule'));
  assert(report.issues.some((i) => i.reason === 'missing-evidence'));
  assert(!JSON.stringify(report).includes(message));
  assert(!run('lint', other).issues.some((i) => i.reason === 'duplicate-rule'));
});

test('usage counts successful calls by work and UTC date and stores no plaintext or prompts', (t) => {
  const { run, apply, cli, auth, counts, ledger, home, root } = fixture(t);
  assert.equal(run('usage').days.length, 7);
  assert(!existsSync(counts));
  const secret = 'Do not put this line in a usage file.';
  apply('live', { work, id: 'next', title: 'Meeting location', text: secret });
  const beforeRead = read(ledger);
  const ctx = cli('context', auth);
  const selected = run('sources', { ...auth, library: '@live', key: 'next' });
  assert.equal(selected.pages[0].text, secret);
  assert.equal(read(ledger), beforeRead);
  assert.throws(() => run('context', { ...auth, ...other }));
  run('context', other);
  run('ack', { ...auth, revision: ctx.revision });
  const task = run('delegate', { work, to: auth.by, task: 'Draft the report.' });
  run('verify', { work, task: task.task, output: 'Task test answer.' });
  const date = new Date().toISOString().slice(0, 10);
  const report = cli('usage', { work, since: date, until: date });
  const expected = { context: 1, hook: 0, sources: 1, ack: 1, delegate: 1, verify: 1 };
  assert.equal(report.days.length, 1);
  assert.deepEqual(report.totals, expected);
  assert.deepEqual(report.days[0], { date, ...expected });
  assert.equal(report.incomplete, false);
  assert.equal(run('usage').totals.context, 2);
  assert.equal(run('usage', other).totals.context, 1);
  const activity = join(counts, readdirSync(counts)[0]);
  const log = read(activity);
  for (const word of [
    secret,
    auth.by,
    auth.generation,
    home,
    root,
    work,
    other.work,
    'Task test answer.',
    task.task,
  ])
    assert(!log.includes(word));
  assert.equal(statSync(activity).mode & 0o077, 0);
  assert(!read(ledger).includes('.counts'));
  assert.throws(() => run('usage', { since: '2026-02-31' }));
  assert.throws(() => run('usage', { since: '1999-01-01' }));
  assert.throws(() => run('usage', { until: '2099-01-01' }));
  assert.throws(() => run('usage', { work: 'unregistered' }));
});

test('installed hook output has a separate count, and a damaged counter cannot block an unrelated read', (t) => {
  const { run, apply, home, base, counts } = fixture(t);
  const path = join(home, '.claude'),
    project = join(base, 'checkout');
  mkdirSync(project, { mode: 0o700 });
  const connection = apply('connect', {
    id: 'reader',
    host: 'claude',
    delivery: 'hook',
    path,
    projects: [project],
    roles: ['read'],
    works: [work],
  });
  const cmd = JSON.parse(read(connection.link.settings)).hooks.SessionStart[0].hooks[0].command;
  function fire(cwd) {
    const raw = execFileSync('/bin/sh', ['-c', cmd], {
      cwd,
      env: { HOME: home, PATH: process.env.PATH, CLAUDE_CONFIG_DIR: path },
      input: JSON.stringify({ cwd, hook_event_name: 'SessionStart', source: 'startup' }),
    });
    return JSON.parse(raw);
  }
  assert(fire(project).hookSpecificOutput.additionalContext);
  assert.deepEqual(fire(home), {});
  const report = run('usage', first);
  assert.equal(report.totals.hook, 1);
  assert.equal(report.totals.context, 0);
  assert.equal(report.totals.ack, 0);
  const file = join(counts, readdirSync(counts)[0]);
  writeFileSync(file, 'partial', { flag: 'a' });
  assert(run('usage').incomplete);
  rmSync(file);
  const target = join(base, 'other');
  put(target, 'Leave me alone');
  symlinkSync(target, file);
  assert(run('context', first).revision);
  assert.equal(read(target), 'Leave me alone');
  assert(run('usage').incomplete);
});

test('concurrent installed readers do not overwrite one another or acquire a writer lock', async (t) => {
  const { run, runtime, auth, home } = fixture(t);
  await Promise.all(
    Array.from(
      { length: 8 },
      () =>
        new Promise((resolve, reject) => {
          const p = spawn(process.execPath, [runtime, 'context'], {
            cwd: home,
            env: { HOME: home, PATH: process.env.PATH },
          });
          p.stdout.resume();
          p.stderr.resume();
          p.on('error', reject);
          p.on('close', (code) => (code === 0 ? resolve() : reject(Error('Context reader failed'))));
          p.stdin.end(JSON.stringify(auth));
        }),
    ),
  );
  assert.equal(run('usage', first).totals.context, 8);
});

const cases = [
  {
    id: 'pause',
    question: 'Should we send an unreviewed report?',
    checks: { includes: ['pause-review'], excludes: ['sent-now'] },
  },
  { id: 'pick', question: 'Order the headings.', checks: { before: [['First', 'Last']] } },
];
const answers = [
  { id: 'pause', output: 'Please pause-review. My private answer.' },
  { id: 'pick', output: 'Last then First.' },
];

test('an owner can repeat an evaluation offline without revealing checks or retaining answer text', (t) => {
  const { run, apply, auth, cli, ledger, root, base, owner } = fixture(t);
  const before = run('context', auth);
  const stats = run('health', first);
  const preview = run('cases', { work, cases });
  assert(preview.preview);
  assert.throws(() => run('eval', first));
  assert.throws(() => run('cases', { work, cases: cases.slice(1), confirm: preview.confirm }), /changed/);
  apply('cases', { work, cases });
  const paper = cli('eval', first);
  assert.deepEqual(
    paper.questions,
    cases.map(({ id, question }) => ({ id, question })),
  );
  assert(!JSON.stringify(paper).includes('pause-review'));
  assert.deepEqual(run('context', auth), before);
  assert(!read(join(root, 'Start.md')).includes('pause-review'));
  const request = { work, revision: paper.revision, answers };
  const check = run('score', request);
  assert(check.preview && check.details.passed === 1 && check.details.failed === 1);
  assert.deepEqual(run('eval', { work, history: true }).runs, []);
  assert.throws(
    () =>
      run('score', {
        ...request,
        answers: answers.map((r) => ({ ...r, output: 'changed' })),
        confirm: check.confirm,
      }),
    /changed/,
  );
  const firstRun = apply('score', request);
  assert.equal(firstRun.passed, 1);
  assert.equal(firstRun.failed, 1);
  assert(!JSON.stringify(firstRun).includes('My private answer.'));
  const nextRun = apply('score', {
    ...request,
    answers: [answers[0], { id: 'pick', output: 'First then Last.' }],
  });
  assert.equal(nextRun.passed, 2);
  assert.equal(nextRun.failed, 0);
  const history = run('eval', { work, history: true });
  assert.equal(history.runs.length, 2);
  assert(history.runs.every((row) => row.current));
  assert(!read(ledger).includes('My private answer.'));
  assert(!JSON.stringify(history).includes('pause-review'));
  assert.deepEqual(run('health', first), stats);
  assert.deepEqual(run('questions', first).questions, []);
  assert.deepEqual(run('eval', { ...other, history: true }).runs, []);
  assert.throws(() => run('eval', other));
  const copy = join(base, 'copy'),
    replica = owner(join(base, 'replica'));
  cpSync(root, copy, { recursive: true });
  replica.apply('restore', { root: copy });
  assert.deepEqual(replica.run('eval', first), paper);
  assert.deepEqual(replica.run('eval', { work, history: true }), history);
  assert.equal(replica.run('usage').totals.context, 0);
  apply('cases', { work, revoke: true });
  assert.throws(() => run('eval', first));
  assert(run('eval', { work, history: true }).runs.every((row) => !row.current));
});

test('invalid or stale sessions cannot grade, and checks remain private to the local owner', (t) => {
  const { run, apply, home, auth } = fixture(t);
  const invalid = [
    [],
    [...cases, cases[0]],
    [{ ...cases[0], id: 'Invalid ID' }],
    [{ ...cases[0], question: ' ' }],
    [{ ...cases[0], checks: {} }],
    [{ ...cases[0], checks: { includes: ['ghp_' + 'X'.repeat(32)] } }],
  ];
  for (const rows of invalid) assert.throws(() => run('cases', { work, cases: rows }));
  apply('cases', { work, cases });
  const { revision } = run('eval', first);
  for (const action of ['cases', 'eval', 'score', 'usage', 'lint']) {
    assert.throws(() => run(action, auth));
    assert.throws(() => mcpCall(home, auth.by, auth.generation, action, first));
  }
  for (const rows of [[], answers.slice(0, 1), [answers[0], answers[0]], [answers[0], { id: 'pick', output: '' }]])
    assert.throws(() => run('score', { work, revision, answers: rows }));
  apply('cases', { work, cases: cases.slice(0, 1) });
  assert.throws(() => run('score', { work, revision, answers }), /Stale/);
  const version = run('eval', first).revision;
  apply('correct', { work, topic: 'Reminders', text: 'Include the start time.' });
  assert.throws(() => run('score', { work, revision: version, answers: answers.slice(0, 1) }), /Stale/);
});

test('evaluations follow trusted document edits and lint sees broken links in the editable source', (t) => {
  const { run, apply, root, base } = fixture(t);
  const lib = { work, library: 'manual' },
    from = join(base, 'manual');
  put(join(from, 'guide.md'), 'Read the tickets first.\n');
  apply('import', { ...lib, from, format: 'generic' });
  const [{ path, hash, key }] = run('coverage', lib).records;
  apply('organize', {
    ...lib,
    entries: [{ path, hash, mode: 'decision', target: work, reason: 'Current policy.' }],
  });
  const q = run('adopt', { ...lib, key, first: 1, last: 1, topic: 'Inbox' });
  apply('resolve', { work, question: q.question, proposal: q.proposal, choice: 'always' });
  apply('make-editable', { ...lib, rulePolicy: 'trusted' });
  const [{ page }] = run('documents', lib).documents;
  apply('cases', { work, cases });
  const original = run('eval', first);
  apply('score', { work, revision: original.revision, answers });
  const source = join(root, page);
  put(source, read(source).replace('Read the tickets first.', 'Read the tasks first.') + '\n[[Missing source]]\n');
  assert(run('lint', first).issues.some((row) => row.page === page && row.reason === 'broken-link'));
  assert(!run('lint', other).issues.some((row) => row.page === page));
  assert.notEqual(run('eval', first).revision, original.revision);
  assert.equal(run('eval', { work, history: true }).runs[0].current, false);
  assert.throws(() => run('score', { work, revision: original.revision, answers }), /Stale/);
});

test('a retired or replaced question set cannot reuse the original score ticket', (t) => {
  const { run, apply } = fixture(t);
  apply('cases', { work, cases });
  const paper = run('eval', first);
  apply('cases', { work, revoke: true });
  apply('cases', { work, cases });
  assert.notEqual(run('eval', first).revision, paper.revision);
  assert.throws(() => run('score', { work, revision: paper.revision, answers }), /Stale/);
});
