import { sha } from '../src/vault.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { command } from '../src/engine.mjs';

const library = { work: 'desk', library: 'old' };
const works = [
  { id: 'orders', title: 'Orders' },
  { id: 'quality', title: 'Quality' },
];

function owner(home) {
  mkdirSync(home, { mode: 0o700 });
  const run = (action, input = {}) => command(home, action, input);
  const confirm = (action, input) => {
    const p = run(action, input);
    assert.ok(p.preview && p.confirm);
    return run(action, { ...input, confirm: p.confirm });
  };
  return { run, confirm };
}

function fixture(t, pages = { 'guide.md': 'Check each order.\n', 'notes.md': 'Second page.\n' }) {
  const base = mkdtempSync(join(realpathSync(tmpdir()), 'coverage-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const home = join(base, 'home');
  const { run, confirm } = owner(home);
  const { root, connection } = confirm('start', {
    work: 'desk',
    title: 'Desk',
    host: 'claude',
    id: 'writer',
    lang: 'en',
  });
  const from = join(base, 'source');
  for (const [path, text] of Object.entries(pages)) {
    mkdirSync(dirname(join(from, path)), { recursive: true, mode: 0o700 });
    writeFileSync(join(from, path), text);
  }
  confirm('import', { ...library, from, format: 'structured' });
  const actor = { by: connection.id, generation: connection.generation };
  const before = run('coverage', library);
  const entries = before.records.map(({ path, hash }) => ({
    path,
    hash,
    target: 'orders',
    mode: 'reference',
    related: ['quality'],
    reason: 'Used when reviewing orders.',
  }));
  const plan = { ...library, works, entries };
  return { base, home, from, root, run, confirm, actor, before, plan };
}

test('only the owner can inspect or confirm placements, and placement grants no access', (t) => {
  const { run, root, actor, before, plan } = fixture(t);
  assert.equal(before.total, 2);
  assert.equal(before.unassigned, 2);
  assert.throws(() => run('coverage', { ...library, ...actor }));
  assert.throws(() => run('organize', { ...plan, ...actor }));
  const preview = run('organize', plan);
  assert.ok(preview.confirm && preview.preview);
  assert.ok(!existsSync(join(root, 'Work', 'Orders.md')));
  assert.deepEqual(run('coverage', library), before);
  const altered = structuredClone(plan);
  altered.entries[0].target = 'quality';
  altered.entries[0].related = [];
  assert.throws(() => run('organize', { ...altered, confirm: preview.confirm }));
  assert.throws(() => run('organize', { ...plan, ...actor, confirm: preview.confirm }));
  run('organize', { ...plan, confirm: preview.confirm });
  assert.throws(() => run('organize', { ...plan, confirm: preview.confirm }));
  const after = run('coverage', library);
  assert.equal(after.placed, 2);
  assert.equal(after.unassigned, 0);
  for (const row of after.records) {
    assert.equal(row.target, 'orders');
    assert.deepEqual(row.related, ['quality']);
    assert.equal(row.mode, 'reference');
  }
  for (const work of ['desk', 'orders', 'quality']) {
    assert.deepEqual(run('context', { work }).references, []);
    assert.deepEqual(run('context', { work }).rules, []);
    assert.deepEqual(run('questions', { work }).questions, []);
  }
  assert.deepEqual(run('sources', { ...library, ...actor }).pages, []);
  assert.throws(() => run('context', { work: 'orders', ...actor }));
});

test('a plan must match every page by path and content exactly once', (t) => {
  const { plan, run, before } = fixture(t);
  const [first, second] = plan.entries;
  assert.notEqual(first.hash, second.hash);
  for (const entries of [
    [first, first],
    [first],
    [first, second, { ...first, path: 'extra.md' }],
    [{ ...first, path: 'renamed.md' }, second],
    [{ ...first, hash: second.hash }, second],
  ]) {
    assert.throws(() => run('organize', { ...plan, entries }));
  }
  assert.deepEqual(run('coverage', library), before);
  assert.equal(run('status').works.length, 1);
});

test('unknown destinations, repeated work definitions and invalid classifications do not create notes', (t) => {
  const { plan, run, root } = fixture(t);
  for (const patch of [{ target: 'missing' }, { related: ['missing'] }, { mode: 'approve-all' }, { reason: ' ' }]) {
    const [first, second] = plan.entries;
    assert.throws(() => run('organize', { ...plan, entries: [{ ...first, ...patch }, second] }));
  }
  assert.throws(() => run('organize', { ...plan, works: [...works, works[0]] }));
  assert.throws(() => run('organize', { ...plan, works: [...works, { id: '../other', title: 'Other' }] }));
  assert.ok(!existsSync(join(root, 'Work', 'Orders.md')));
});

test('editing an archived page invalidates a pending plan without overwriting that edit', (t) => {
  const { plan, run, root, from } = fixture(t);
  const { confirm } = run('organize', plan);
  const file = join(root, 'Sources', 'old', 'guide.md');
  writeFileSync(file, 'Changed since preview.\n');
  assert.throws(() => run('organize', { ...plan, confirm }));
  assert.equal(readFileSync(file, 'utf8'), 'Changed since preview.\n');
  assert.equal(readFileSync(join(from, 'guide.md'), 'utf8'), 'Check each order.\n');
  assert.equal(run('status').works.length, 1);
});

test('each finding needs one matching review, even when several belong to one page', (t) => {
  const { run, plan, before, confirm } = fixture(t, {
    'lessons/procedure.md': '- Unverified guidance\nLocal files in /home/operator/cache\n' + 'a'.repeat(3250) + '\n',
  });
  const checks = [
    { reason: 'local-path', action: 'mask', note: 'Hide the local machine path.' },
    { reason: 'large-page', action: 'segment', note: 'Reference only the relevant lines.' },
    { reason: 'check-evidence', action: 'hold', note: 'Wait for independent evidence.' },
  ];
  const [entry] = plan.entries;
  assert.equal(before.pending, 3);
  for (const reviews of [
    checks.slice(1),
    [...checks, checks[0]],
    [{ ...checks[0], action: 'segment' }, ...checks.slice(1)],
    [{ ...checks[0], action: 'example' }, ...checks.slice(1)],
    [{ ...checks[0], reason: 'wrong-reason' }, ...checks.slice(1)],
    [{ ...checks[0], note: '' }, ...checks.slice(1)],
  ]) {
    assert.throws(() => run('organize', { ...plan, entries: [{ ...entry, reviews }] }));
  }
  confirm('organize', { ...plan, entries: [{ ...entry, reviews: checks }] });
  const after = run('coverage', library);
  assert.equal(after.reviewed, 3);
  assert.equal(after.pending, 0);
  assert.equal(after.placed, 1);
  assert.equal(run('audit', library).issues.length, 3);
  const selection = { ...library, key: after.records[0].key, target: 'orders' };
  assert.throws(() => run('publish', { ...selection, first: 1, last: 1 }));
  assert.throws(() => run('publish', { ...selection, first: 3, last: 3 }));
  const masked = confirm('publish', { ...selection, first: 2, last: 2 });
  assert.equal(masked.text, 'Local files in {{LOCAL_PATH}}');
  assert.match(run('sources', selection).pages[0].text, /\/home\/operator\/cache/);
});

test('candidate, archive and private records cannot become grants or proposed rules', (t) => {
  const { run, plan, confirm } = fixture(t, {
    'draft.md': 'Pending feedback.\n',
    'report.md': 'Trial results.\n',
    'private.md': 'Owner note.\n',
  });
  plan.entries.forEach((entry, index) => {
    entry.mode = ['candidate', 'archive', 'private'][index];
  });
  confirm('organize', plan);
  for (const { key } of run('coverage', library).records) {
    const input = { ...library, key, target: 'orders', first: 1, last: 1 };
    assert.throws(() => run('publish', input));
    assert.throws(() => run('adopt', { ...input, topic: 'priority' }));
  }
  assert.deepEqual(run('questions', { work: 'orders' }).questions, []);
});

test('portable backup retains classification after source removal and drops the original host grant', (t) => {
  const { base, home, root, from, run, confirm, actor, plan } = fixture(t);
  confirm('organize', plan);
  const expected = run('coverage', library);
  const restored = owner(join(base, 'new-home'));
  const copy = join(base, 'restored');
  cpSync(root, copy, { recursive: true });
  rmSync(from, { recursive: true });
  rmSync(home, { recursive: true });
  restored.confirm('restore', { root: copy });
  assert.deepEqual(restored.run('coverage', library).records, expected.records);
  assert.equal(restored.run('audit', library).intact, 2);
  assert.equal(restored.run('status').connections.length, 0);
  assert.throws(() => restored.run('context', { work: 'desk', ...actor }));
});

test('corroboration must cite an existing line of a different unchanged document', (t) => {
  const { run, plan, confirm } = fixture(t, {
    'lessons/picking.md': '- Prioritize glassware.\n',
    'warehouse.md': 'The packing checklist gives glassware priority.\n',
  });
  const lesson = plan.entries.find((e) => e.path === 'lessons/picking.md');
  const source = plan.entries.find((e) => e.path === 'warehouse.md');
  const review = { reason: 'check-evidence', action: 'supported', note: 'Check the warehouse packing checklist.' };
  lesson.reviews = [review];
  for (const evidence of [
    undefined,
    { path: lesson.path, hash: lesson.hash, line: 1 },
    { path: source.path, hash: lesson.hash, line: 1 },
    { path: source.path, hash: source.hash, line: 99 },
  ]) {
    review.evidence = evidence;
    assert.throws(() => run('organize', plan));
  }
  review.evidence = { path: source.path, hash: source.hash, line: 1 };
  confirm('organize', plan);
  assert.equal(run('coverage', library).reviewed, 1);
  assert.deepEqual(run('context', { work: 'orders' }).references, []);
});

test('reclassification requires explicit revocation of prior grants', (t) => {
  const { run, plan, before, confirm } = fixture(t);
  const passage = { ...library, key: before.records[0].key, first: 1, last: 1 };
  confirm('publish', passage);
  assert.throws(() => run('organize', plan));
  assert.equal(run('context', { work: 'desk' }).references.length, 1);
  confirm('publish', { ...passage, revoke: true });
  confirm('organize', plan);
  assert.deepEqual(run('context', { work: 'desk' }).references, []);
});

test('coverage reports drift by path while keeping the receipt scoped to this copy', (t) => {
  const { run, plan } = fixture(t);
  const p = structuredClone(plan);
  p.entries[0].hash = 'stale';
  p.entries.push(p.entries[0]);
  p.entries[1].path = 'gone.md';
  const drift = run('coverage', p).drift;
  assert.deepEqual(drift, {
    added: ['notes.md'],
    changed: ['guide.md'],
    duplicates: ['guide.md'],
    missing: ['gone.md'],
  });
  assert.throws(() => run('organize', p));
});

test('a contradictory source freezes both adoption and publication, including across restore', (t) => {
  const { root, base, run, confirm, plan, before } = fixture(t, {
    'guide.md': 'Earlier observation\nCheck original evidence.\n',
    'late.md': 'Counterexample\n',
  });
  const [a, b] = plan.entries;
  a.holds = [
    { first: 1, last: 1, note: 'Check changed assumptions', evidence: { path: b.path, hash: b.hash, line: 1 } },
  ];
  b.mode = 'candidate';
  confirm('organize', plan);
  const first = { ...library, key: before.records[0].key, first: 1, last: 1 };
  const second = { ...first, first: 2, last: 2 };
  assert.throws(() => run('publish', first));
  assert.throws(() => run('adopt', { ...first, topic: 'outage' }));
  assert.throws(() => run('publish', { ...second, target: 'desk' }));
  const grant = confirm('publish', second);
  assert.equal(grant.work, 'orders');
  const c = confirm('connect', { host: 'codex', id: 'operator', works: ['orders'] }).connection;
  const page = run('sources', { ...second, work: 'orders', by: c.id, generation: c.generation }).pages[0];
  assert.deepEqual(Object.keys(page).sort(), ['approved', 'key', 'text']);
  assert.equal(page.text, 'Check original evidence.');
  const r = owner(join(base, 'another'));
  const copy = join(base, 'copied');
  cpSync(root, copy, { recursive: true });
  const ledger = join(copy, '.tactpin', 'state.json');
  const original = readFileSync(ledger, 'utf8'),
    changed = JSON.parse(original);
  changed.grants[0].first = 1;
  writeFileSync(ledger, JSON.stringify(changed));
  assert.throws(() => r.run('restore', { root: copy }));
  writeFileSync(ledger, original);
  r.confirm('restore', { root: copy });
  assert.throws(() => r.run('publish', first));
});

test('the digest catches an empty index even when no links remain to fail', (t) => {
  const { root, run, plan } = fixture(t);
  writeFileSync(join(root, 'Sources', 'old', '_index.md'), '# Empty\n');
  assert(!run('audit', library).ok);
  assert.throws(() => run('organize', plan));
});

test('a live proposal cannot bypass a later classification and an unreadable delegate cannot fetch instructions', (t) => {
  const { run, confirm, plan, before } = fixture(t);
  const q = run('adopt', { ...library, key: before.records[0].key, first: 1, last: 1, topic: 'order' });
  assert.throws(() => run('organize', plan));
  const d = confirm('resolve', { work: 'desk', question: q.question, proposal: q.proposal, choice: 'always' });
  assert.throws(() => run('organize', plan));
  const c = confirm('connect', { host: 'custom', id: 'scheduler', works: ['desk'], roles: ['delegate'] }).connection;
  assert.throws(() =>
    run('delegate', { work: 'desk', by: c.id, generation: c.generation, to: 'writer', task: 'probe' }),
  );
  confirm('retire', { work: 'desk', rule: d.rule });
  assert.equal(confirm('organize', plan).classified, 2);
});

test('a previous device is kept intact and only its detached backup can be upgraded', (t) => {
  const { root, home, run, base } = fixture(t);
  const backup = join(base, 'copied');
  const ledger = join(root, '.tactpin', 'state.json');
  const data = JSON.parse(readFileSync(ledger, 'utf8'));
  data.schema = 6;
  const raw = JSON.stringify(data);
  writeFileSync(ledger, raw);
  const registry = join(home, '.local/share/tactpin/personal/device.json');
  const reg = JSON.parse(readFileSync(registry, 'utf8'));
  reg.hash = sha(raw);
  writeFileSync(registry, JSON.stringify(reg));
  assert.throws(() => run('refresh'), /previous/);
  cpSync(root, backup, { recursive: true });
  const r = owner(join(base, 'fresh'));
  r.confirm('restore', { root: backup });
  assert.equal(JSON.parse(readFileSync(join(backup, '.tactpin/state.json'))).schema, 10);
  assert.equal(readFileSync(ledger, 'utf8'), raw);
  assert.deepEqual(r.run('status').connections, []);
});

test('a proposal cannot expand a reviewed excerpt into an unrelated work', (t) => {
  const { run, plan, confirm, before, root } = fixture(t);
  confirm('organize', plan);
  const q = run('adopt', { ...library, key: before.records[0].key, first: 1, last: 1, topic: 'Check' });
  const decision = { work: q.work, question: q.question, proposal: q.proposal, choice: 'always' };
  assert.throws(() => run('resolve', { ...decision, works: ['orders', 'desk'] }));
  const preview = run('resolve', { ...decision, works: ['orders', 'quality'] });
  assert.ok(preview.confirm);
  writeFileSync(join(root, 'Sources', 'old', 'guide.md'), 'Another rule.');
  assert.throws(() => run('resolve', { ...decision, works: ['orders', 'quality'], confirm: preview.confirm }));
  assert.equal(run('context', { work: 'orders' }).text, '');
});
