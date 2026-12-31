import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { command } from '../src/engine.mjs';
import { sha } from '../src/vault.mjs';

const lib = { work: 'desk', library: 'guides' };
const entry = ({ path, hash }) => ({
  path, hash, target: 'shop', related: ['orders'], mode: 'reference', reason: 'Confirmed procedure.',
});
function owner(home) {
  mkdirSync(home, { mode: 0o700 });
  const run = (action, data = {}) => command(home, action, data);
  const apply = (action, data) => {
    const preview = run(action, data);
    assert.equal(preview.preview, true);
    return run(action, { ...data, confirm: preview.confirm });
  };
  return { run, apply };
}
function sample(t, documents = { 'b.md': 'Pack first.\nPrivate note.\nSend last.\n', 'd.md': 'Labels\n' }) {
  const base = mkdtempSync(join(realpathSync(tmpdir()), 'tactpin-editions-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const { run, apply } = owner(join(base, 'home'));
  const { root } = apply('start', { work: 'desk', title: 'Desk' });
  const from = join(base, 'input');
  const write = (key, body) => {
    mkdirSync(dirname(join(from, key)), { recursive: true });
    writeFileSync(join(from, key), body);
  };
  for (const [path, text] of Object.entries(documents)) write(path, text);
  const incoming = { ...lib, from };
  apply('import', { ...incoming, format: 'structured' });
  const records = () => run('coverage', lib).records;
  const works = [{ id: 'shop', title: 'Packing' }, { id: 'orders', title: 'Orders' }];
  const organize = (entries = records().map(entry)) => apply('organize', { ...lib, works, entries });
  const register = () => {
    const { id, generation } = apply('connect', { id: 'author', host: 'local', works: ['shop', 'orders'] }).connection;
    return { by: id, generation };
  };
  return { base, root, run, apply, write, incoming, records, organize, register };
}
const first = { ...lib, key: '0001', first: 1, last: 1 };
const third = { ...first, first: 3, last: 3 };
const shop = { work: 'shop' };
const publication = { ...shop, library: lib.library, key: first.key };
const decision = ({ question, proposal }) => ({ ...shop, question, proposal, choice: 'always' });

test('publishing separated lines keeps both, never the gap, with stable scope, exact removal and offline restore', (t) => {
  const { root, base, run, apply, records, organize, register } = sample(t);
  const entries = records().map(entry);
  entries[0].holds = [{ first: 2, last: 2, note: 'Not yet verified.' }];
  organize(entries);
  const actor = register();
  const page = (work = 'shop') => run('sources', { ...publication, ...actor, work }).pages[0];
  apply('publish', { ...first, target: 'orders' });
  apply('publish', third);
  const before = run('context', shop).revision;
  const preview = run('publish', first);
  assert.deepEqual(preview.details.passages, ['Pack first.', 'Send last.']);
  assert.equal(page().text, 'Send last.');
  run('publish', { ...first, confirm: preview.confirm });
  const after = run('context', shop);
  assert.equal(after.references.length, 1);
  assert.notEqual(before, after.revision);
  assert.deepEqual(page().passages, ['Pack first.', 'Send last.']);
  assert.doesNotMatch(JSON.stringify(page()), /Private|path|hash/);
  assert.equal(page('orders').text, 'Pack first.');
  assert.equal(run('sources', { ...publication, ...actor, query: 'Private' }).pages.length, 0);
  apply('publish', third);
  assert.equal(run('context', shop).revision, after.revision);
  assert.throws(() => run('publish', { ...first, last: 3, replace: true }));
  assert.throws(() => run('publish', { ...first, last: 3, revoke: true }));
  assert.throws(() => run('publish', { ...first, last: undefined, revoke: true }));
  const copy = join(base, 'copy'), restored = owner(join(base, 'second'));
  cpSync(root, copy, { recursive: true });
  const result = restored.run('restore', { root: copy });
  assert.deepEqual(result.details.references.find((g) => g.work === 'shop').passages, page().passages);
  restored.run('restore', { root: copy, confirm: result.confirm });
  assert.equal(restored.run('context', shop).revision, after.revision);
  apply('publish', { ...first, revoke: true });
  assert.equal(page().text, 'Send last.');
  assert.equal(run('context', shop).revision, before);
  apply('publish', { ...first, replace: true });
  assert.equal(page().text, 'Pack first.');
  apply('publish', { ...lib, key: first.key, revoke: true });
  assert.equal(run('context', shop).references.length, 0);
  assert.equal(page('orders').text, 'Pack first.');
});

test('a reviewed update keeps path keys, withdraws exactly the stale grants and decisions, and requires new review', (t) => {
  const { root, base, run, apply, incoming, write, records, organize, register } = sample(t, {
    'b.md': 'Old rule.\n', 'd.md': 'Stable rule.\n', 'gone.md': 'Last reference.\n',
  });
  organize();
  const actor = register();
  const active = apply('resolve', decision(run('adopt', { ...first, topic: 'Priority' })));
  const issued = run('delegate', { ...shop, to: 'author', task: 'Prepare the report.' });
  for (const { key } of records()) apply('publish', { ...first, key });
  const original = run('context', shop);
  const update = { ...incoming };
  write('a.md', 'New source.\n');
  write('b.md', 'Replacement rule.\n');
  rmSync(join(incoming.from, 'gone.md'));
  assert.throws(() => run('update', { ...update, ...actor, work: 'shop' }));
  const preview = run('update', update);
  assert.equal(preview.details.edition, 2);
  assert.deepEqual(preview.details.changed, ['b.md']);
  assert.deepEqual(preview.details.added, ['a.md']);
  assert.deepEqual(preview.details.removed, ['gone.md']);
  assert.deepEqual(preview.details.suspended.grants.map((g) => g.text), ['Old rule.', 'Last reference.']);
  assert.equal(preview.details.suspended.rules[0].id, active.rule);
  assert.equal(existsSync(join(root, preview.details.index)), false);
  assert.equal(run('context', shop).revision, original.revision);
  write('b.md', 'Final replacement rule.\n');
  assert.throws(() => run('update', { ...update, confirm: preview.confirm }));
  const result = apply('update', update);
  assert.equal(readFileSync(join(root, dirname(result.previousIndex), 'b.md'), 'utf8'), 'Old rule.\n');
  assert.equal(readFileSync(join(root, dirname(result.index), 'b.md'), 'utf8'), 'Final replacement rule.\n');
  assert.equal(readFileSync(join(incoming.from, 'b.md'), 'utf8'), 'Final replacement rule.\n');
  assert.ok(run('audit', incoming).ok);
  assert.deepEqual(records().map((f) => f.key), ['0004', '0001', '0002']);
  assert.deepEqual(run('context', shop).references.map((r) => r.key), ['0002']);
  assert.equal(run('context', shop).rules.length, 0);
  assert.equal(run('verify', { ...shop, task: issued.task, output: 'Old answer.' }).status, 'stale');
  assert.throws(() => run('publish', first));
  assert.throws(() => run('adopt', { ...first, topic: 'Priority' }));
  const pending = records().filter((r) => r.pendingReview).map(entry);
  assert.equal(pending.length, 2);
  assert.throws(() => run('organize', { ...lib, partial: true, entries: records().map(entry) }));
  apply('organize', { ...lib, partial: true, entries: pending });
  assert.equal(run('coverage', lib).pendingReview, 0);
  assert.equal(run('context', shop).references.length, 1);
  apply('publish', first);
  assert.equal(run('sources', { ...publication, ...actor }).pages[0].text, 'Final replacement rule.');
  const current = apply('resolve', decision(run('adopt', { ...first, topic: 'Priority' })));
  assert.throws(() => run('retire', { ...shop, rule: current.rule, restore: active.revision }));
  assert.equal(run('update', update).details.unchanged, true);
  const copy = join(base, 'copy');
  cpSync(root, copy, { recursive: true });
  rmSync(incoming.from, { recursive: true });
  const restored = owner(join(base, 'another'));
  restored.apply('restore', { root: copy });
  assert.equal(restored.run('coverage', lib).previous[0].index, result.previousIndex);
  assert.equal(restored.run('context', shop).revision, run('context', shop).revision);
  writeFileSync(join(copy, dirname(result.previousIndex), 'b.md'), 'Altered');
  assert.throws(() => owner(join(base, 'tampered')).run('restore', { root: copy }));
});

test('source withdrawal cancels stale proposals and one-time guidance, even when no recurring rule was active', (t) => {
  const { run, apply, incoming, write, organize, register } = sample(t);
  organize();
  register();
  const q = run('adopt', { ...first, topic: 'Priority' });
  const once = (topic) => apply('resolve', {
    ...decision(run('adopt', { ...first, topic })), choice: 'once', target: 'author',
  }).once;
  const id = once('First');
  const request = { ...shop, to: 'author', task: 'Process this order.' };
  const task = run('delegate', { ...request, once: once('Second') });
  write('b.md', 'New rule.\n');
  const result = apply('update', incoming);
  assert.equal(result.suspended.questions.length, 1);
  assert.equal(result.suspended.exceptions.length, 2);
  assert.throws(() => run('resolve', decision(q)));
  assert.throws(() => run('delegate', { ...request, proposals: [q.proposal] }));
  assert.throws(() => run('delegate', { ...request, once: id }));
  assert.equal(run('verify', { ...shop, task: task.task, output: 'Retired answer.' }).status, 'stale');
});

test('a changed supporting document freezes the dependent passage without exposing newly held or missing text', (t) => {
  const { run, apply, write, incoming, organize, records } = sample(t, {
    'lessons/guide.md': '- Fragile first\n', 'proof.md': 'Glassware priority.\n',
  });
  const [guide, proof] = records().map(entry);
  guide.reviews = [{
    reason: 'check-evidence', action: 'supported', note: 'See packing manual.',
    evidence: { path: proof.path, hash: proof.hash, line: 1 },
  }];
  organize([guide, proof]);
  apply('publish', first);
  write('proof.md', 'Changed priorities.\n');
  const result = apply('update', incoming);
  assert.deepEqual(result.affected, ['lessons/guide.md']);
  assert.equal(run('context', shop).references.length, 0);
  assert.throws(() => run('organize', { ...lib, partial: true, entries: [guide] }));
  assert.throws(() => run('publish', first));
  rmSync(join(incoming.from, 'proof.md'));
  rmSync(join(incoming.from, 'lessons/guide.md'));
  const empty = apply('update', incoming);
  assert.equal(empty.removed.length, 2);
  assert.equal(run('coverage', lib).total, 0);
  assert.equal(run('audit', incoming).ok, true);
});

test('a held passage needs fresh review even after another update and unchanged selected lines use a new revision', (t) => {
  const { run, apply, incoming, write, records, organize } = sample(t);
  const entries = records().map(entry);
  entries[0].holds = [{ first: 2, last: 2, note: 'Await confirmation.' }];
  organize(entries);
  apply('publish', first);
  const prior = run('context', shop).revision;
  write('b.md', 'Pack first.\nRevised details.\nSend last.\n');
  const updated = apply('update', incoming);
  assert.equal(updated.pending[0].priorHolds.length, 1);
  write('b.md', 'Pack first.\nAvailable to the team.\nSend last.\n');
  apply('update', incoming);
  const reviewed = entry(records()[0]);
  const plan = { ...lib, partial: true, entries: [reviewed] };
  assert.throws(() => run('organize', plan), /prior holds/);
  assert.throws(() => run('publish', first));
  reviewed.releaseHolds = 'The source owner confirmed the new second line.';
  apply('organize', plan);
  apply('publish', first);
  assert.notEqual(run('context', shop).revision, prior);
  assert.equal(records()[0].releaseHolds, reviewed.releaseHolds);
});

test('a source withheld by the scanner loses active access and prior copies are not overwritten', (t) => {
  const { run, apply, write, incoming, root, organize } = sample(t);
  organize();
  apply('publish', first);
  write('b.md', '#!/example\nThis page is executable now.');
  const change = apply('update', incoming);
  assert.ok(change.removed.includes('b.md'));
  assert.equal(change.plan.exclusions.reasons.executable, 1);
  assert.equal(run('context', shop).references.length, 0);
  assert.equal(existsSync(join(root, dirname(change.index), 'b.md')), false);
  assert.match(readFileSync(join(root, dirname(change.previousIndex), 'b.md'), 'utf8'), /Pack first/);
  write('b.md', 'The source returned.\n');
  const restored = apply('update', incoming);
  assert.equal(restored.pending[0].key, '0003');
  assert.throws(() => run('publish', first));
  assert.throws(() => run('publish', { ...first, key: '0003' }));
});

test('a detached 0.6.1 grant can gain another passage without publishing the gap or editing the old device', (t) => {
  const { root, base, apply, organize } = sample(t);
  organize();
  apply('publish', first);
  const old = join(base, 'legacy');
  cpSync(root, old, { recursive: true });
  const ledger = join(old, '.tactpin/state.json');
  const state = JSON.parse(readFileSync(ledger));
  state.schema = 7;
  state.grants = [{ ...publication, first: 1, last: 1, hash: sha('Pack first.') }];
  const original = JSON.stringify(state);
  writeFileSync(ledger, original);
  const upgraded = owner(join(base, 'upgraded'));
  upgraded.apply('upgrade', { from: old, root: join(base, 'new-vault') });
  const c = upgraded.apply('connect', { host: 'local', id: 'reader', works: ['shop'] }).connection;
  const retrieve = () => upgraded.run('sources', { ...publication, by: c.id, generation: c.generation }).pages[0];
  assert.equal(retrieve().text, 'Pack first.');
  upgraded.apply('publish', third);
  assert.deepEqual(retrieve().passages, ['Pack first.', 'Send last.']);
  assert.equal(readFileSync(ledger, 'utf8'), original);
});
