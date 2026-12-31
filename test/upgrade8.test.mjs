import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, rmSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { command } from '../src/engine.mjs';
import { disk, ledgerName, sha } from '../src/vault.mjs';

const read = path => readFileSync(path, 'utf8');
const data = path => JSON.parse(read(path));
function write(path, body) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, typeof body === 'string' ? body : JSON.stringify(body) + '\n', { mode: 0o600 });
}
function snapshot(root) {
  return Object.fromEntries(readdirSync(root, { recursive: true })
    .filter(p => statSync(join(root, p)).isFile())
    .map(p => [p, sha(readFileSync(join(root, p)))]));
}

function fixture(t) {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'upgrade eight '));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const run = (action, input = {}) => command(home, action, input);
  const apply = (action, input) => {
    const preview = run(action, input);
    assert.ok(preview.preview && preview.confirm);
    return run(action, { ...input, confirm: preview.confirm });
  };
  const from = join(home, 'Original');
  const root = join(home, 'New');
  const ledger = join(from, ledgerName);
  const registry = disk(home).registry;
  const work = 'tasks', source = join(home, 'old-source');
  const lib = { work, library: 'manual' };
  const { connection } = apply('start', { root: from, id: 'desk', work, lang: 'ko', title: '기록', host: 'local' });
  const captured = run('capture', { work, text: 'Remember this.', by: connection.id, generation: connection.generation });
  apply('triage', { work, memo: captured.memo, choice: 'held' });
  const changed = run('capture', { work, text: 'Edit after review.' });
  apply('triage', { work, memo: changed.memo, choice: 'reviewed' });
  write(join(from, changed.page), 'Edited by owner.\n');

  const native = join(from, 'Inbox/tasks/handwritten.md');
  write(native, 'My handwritten draft.\n');
  const manual = run('weekly').memos.find(m => m.page.endsWith('/handwritten.md'));
  apply('triage', { work, memo: manual.memo, choice: 'archive' });
  const loose = join(from, 'Inbox/notes.md');
  write(loose, '---\nwork_id: tasks\n---\nAn untracked draft.\n');
  write(join(from, 'Inbox/README.md'), 'Owner custom introduction.\n');
  write(join(from, 'Inbox/extra.txt'), 'Extra file.\n');
  write(join(source, 'inbox/prior.md'), 'Original inbox page.\n');
  write(join(source, 'guide.md'), 'Reviewed one\nWithheld text\nReviewed three\n');
  const moving = join(source, 'moving.md');
  write(moving, 'First snapshot.\n');
  apply('import', { ...lib, from: source, format: 'structured' });
  const guide = run('coverage', lib).records.find(f => f.path === 'guide.md');
  for (const n of [1, 3]) apply('publish', { ...lib, key: guide.key, first: n, last: n });
  const imported = run('weekly').memos.find(m => m.imported);
  apply('triage', { work, memo: imported.memo, choice: 'reviewed' });
  for (const text of ['Second snapshot.', 'Third snapshot.']) {
    write(moving, text + '\n');
    apply('update', { ...lib, from: source });
  }

  // Reproduce the on-disk 0.7 schema without requiring Git history in a
  // source archive. No live bindings, host receipts or newer fields travel.
  const state = data(ledger);
  state.schema = 8;
  delete state.live;
  delete state.guides;
  write(ledger, state);
  write(registry, { ...data(registry), hash: sha(read(ledger)) });
  return { home, from, root, ledger, registry, run, apply, args: { from, root }, work, lib,
    source, moving, captured, changed, imported, manual, loose, guide };
}

test('0.7 upgrade retains all editions, separate references and every visible native or manual memo', (t) => {
  const f = fixture(t);
  const { run, apply, args, from, root, registry, lib, work } = f;
  const before = snapshot(from), previousRegistration = read(registry);
  const { details } = run('upgrade', args);
  assert.equal(details.schema, 8);
  assert.equal(details.inboxFiles, 4);
  assert.equal(details.libraries[0].editions, 3);
  assert.equal(details.references[0].passages.length, 2);
  assert.ok(!existsSync(root));
  assert.ok(!existsSync(details.backup));
  assert.match(details.backup, /before-0\.9-[0-9a-f]+\.json$/);
  const result = apply('upgrade', args);
  assert.equal(read(result.backup), previousRegistration);
  assert.equal(statSync(result.backup).mode & 0o777, 0o600);
  assert.deepEqual(snapshot(from), before);
  assert.equal(data(join(root, ledgerName)).schema, 10);
  assert.equal(data(registry).root, root);
  assert.deepEqual(run('status').connections, []);
  assert.ok(!existsSync(join(root, 'Inbox/extra.txt')));
  assert.doesNotMatch(read(join(root, 'Inbox/README.md')), /Owner custom introduction/);
  for (const name of Object.keys(before)) {
    if (!name.startsWith('Sources/') && !name.startsWith('Inbox/')) continue;
    if (!name.endsWith('.md') || name === 'Inbox/README.md') continue;
    assert.equal(sha(readFileSync(join(root, name))), before[name]);
  }

  const week = run('weekly');
  assert.equal(week.memos.length, 5);
  assert.equal(week.memos.find(m => m.memo === f.captured.memo).status, 'held');
  assert.equal(week.memos.find(m => m.memo === f.changed.memo).edited, true);
  assert.equal(week.memos.find(m => m.memo === f.manual.memo).status, 'archived');
  assert.equal(week.memos.find(m => m.memo === f.imported.memo).status, 'reviewed');
  assert.equal(week.memos.find(m => m.page === 'Inbox/notes.md').status, 'pending');
  assert(!week.issues.some(i => i.reason === 'missing-memo'));
  assert.equal(run('coverage', lib).index, 'Sources/manual.v3/_index.md');
  assert.equal(run('audit', lib).ok, true);
  const c = apply('connect', { id: 'reader', host: 'local', works: [work], roles: ['read'] }).connection;
  const scoped = { ...lib, key: f.guide.key, by: c.id, generation: c.generation };
  const invoke = () => JSON.parse(execFileSync(process.execPath, [result.runtime, 'sources'], {
    input: JSON.stringify(scoped), cwd: f.home, env: { HOME: f.home, PATH: process.env.PATH },
  })).pages[0];
  assert.deepEqual(invoke().passages, ['Reviewed one', 'Reviewed three']);
  write(f.moving, 'Fourth snapshot.\n');
  assert.equal(apply('update', { ...lib, from: f.source }).edition, 4);
  assert.equal(run('coverage', lib).previous.length, 3);
  assert.equal(run('weekly').memos.find(m => m.memo === f.imported.memo).status, 'reviewed');
  assert.deepEqual(invoke().passages, ['Reviewed one', 'Reviewed three']);
  assert.deepEqual(snapshot(from), before);
});

test('0.7 detached copy checks hand edits, identity of each edition and registration before writing', (t) => {
  const f = fixture(t);
  rmSync(f.registry);
  const preview = f.run('upgrade', f.args);
  assert.equal(preview.details.backup, null);
  write(f.loose, 'Changed after preview.\n');
  assert.throws(() => f.run('upgrade', { ...f.args, confirm: preview.confirm }), /changed/);
  assert(!existsSync(f.root));
  assert(!existsSync(f.registry));

  const old = data(f.ledger);
  const bad = structuredClone(old);
  bad.libraries[0].editions[0].id = '../Work';
  write(f.ledger, bad);
  assert.throws(() => f.run('upgrade', f.args));
  write(f.ledger, old);
  const page = join(f.from, 'Sources/manual/moving.md');
  const body = read(page);
  write(page, 'Corrupt old source.\n');
  assert.throws(() => f.run('upgrade', f.args));
  assert(!existsSync(f.root));
  assert(!existsSync(f.registry));
  write(page, body);
  assert.equal(f.apply('upgrade', f.args).backup, null);
  assert.equal(read(join(f.root, 'Inbox/notes.md')), read(f.loose));
});

test('native memo links and Inbox shortcuts block a 0.7 upgrade without writing either folder', (t) => {
  const f = fixture(t), original = read(f.registry);
  const link = join(f.from, 'Inbox/shortcut.md');
  const external = join(f.home, 'elsewhere.md');
  write(external, 'Unrelated.\n');
  for (const make of [
    () => symlinkSync(external, link),
    () => symlinkSync(f.source, link),
    () => linkSync(external, link),
  ]) {
    make();
    assert.throws(() => f.run('upgrade', f.args));
    assert.equal(read(f.registry), original);
    assert(!existsSync(f.root));
    rmSync(link);
  }
  writeFileSync(link, Buffer.from([0xe2, 0x82]));
  assert.throws(() => f.run('upgrade', f.args), /UTF-8/);
  assert.equal(read(f.registry), original);
  assert(!existsSync(f.root));
  rmSync(link);
  rmSync(join(f.from, f.captured.page));
  assert.throws(() => f.run('upgrade', f.args));
  assert.equal(read(f.registry), original);
  assert(!existsSync(f.root));
});
