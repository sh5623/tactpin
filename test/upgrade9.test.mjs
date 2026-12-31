import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { command } from '../src/engine.mjs';
import { disk, ledgerName, sha } from '../src/vault.mjs';

const read = (path) => readFileSync(path, 'utf8');
const data = (path) => JSON.parse(read(path));
const work = 'reports';
const lib = { work, library: 'manual' };
function write(path, value) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value) + '\n', { mode: 0o600 });
}
function snapshot(dir) {
  return Object.fromEntries(
    readdirSync(dir, { recursive: true })
      .filter((p) => statSync(join(dir, p)).isFile())
      .map((p) => [p, sha(readFileSync(join(dir, p)))]),
  );
}
function device(home) {
  const run = (action, input = {}) => command(home, action, input);
  const apply = (action, input) => {
    const preview = run(action, input);
    assert(preview.preview && preview.confirm);
    return run(action, { ...input, confirm: preview.confirm });
  };
  return { run, apply };
}
function legacy(t) {
  const base = mkdtempSync(join(realpathSync(tmpdir()), 'upgrade nine '));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const home = join(base, 'old');
  mkdirSync(home, { mode: 0o700 });
  const { run, apply } = device(home);
  const from = join(home, 'Previous'),
    root = join(home, 'Next');
  const ledger = join(from, ledgerName),
    registry = disk(home).registry;
  const { connection } = apply('start', { root: from, work, title: 'Writing', host: 'local', id: 'owner' });
  const memo = run('capture', { work, text: 'Keep this draft.' });
  apply('triage', { work, memo: memo.memo, choice: 'held' });
  const incoming = join(base, 'incoming');
  write(join(incoming, 'review.md'), 'Selected line.\r\nPrivate line.\r\n');
  apply('import', { ...lib, from: incoming, format: 'generic' });
  apply('publish', { ...lib, key: '0001', first: 1, last: 1 });
  rmSync(incoming, { recursive: true });
  const q = run('propose', { work, topic: 'Timing', text: 'Confirm the date before publishing.' });
  const { rule } = apply('resolve', { work, question: q.question, proposal: q.proposal, choice: 'always' });
  apply('live', { work, id: 'meeting', title: 'Sync', text: 'Friday' });
  apply('live', {
    work,
    id: 'day',
    title: 'Day',
    kind: 'choice',
    text: 'mon',
    choices: [
      { value: 'mon', text: 'Send on Monday.' },
      { value: 'thu', text: 'Send on Thursday.' },
    ],
  });
  apply('guide', {
    work,
    required: ['Check pending questions.'],
    requiredRules: [rule],
    items: [
      { task: 'Weekly report', title: 'Current format', library: lib.library, key: '0001' },
      { task: 'Schedule', title: 'Next sync', live: 'meeting' },
    ],
  });
  const prior = run('context', { work });
  // A portable schema 9 fixture works from a downloaded archive with no Git history.
  const state = data(ledger);
  state.schema = 9;
  for (const key of ['documents', 'caseSuites', 'caseResults']) delete state[key];
  write(ledger, state);
  write(registry, { ...data(registry), hash: sha(read(ledger)) });
  const old = join(from, state.works[0].note);
  const moved = 'Work/Editorial/Planning.md',
    note = join(from, moved);
  mkdirSync(dirname(note));
  renameSync(old, note);
  write(note, (read(note) + '\nUnpublished draft.\n').replace(/\r?\n/g, '\r\n'));
  write(join(from, 'Inbox/loose.md'), '---\nwork_id: reports\n---\nUnfiled ✨.\n');
  return {
    run,
    apply,
    home,
    base,
    from,
    root,
    ledger,
    registry,
    connection,
    memo,
    prior,
    moved,
    note,
    args: { from, root },
  };
}

test('0.8 upgrade keeps exact notes, live choices, task routes, required rules and previously approved evidence', (t) => {
  const f = legacy(t);
  const original = snapshot(f.from),
    before = read(f.registry);
  const { details } = f.run('upgrade', f.args);
  assert.equal(details.schema, 9);
  assert.equal(details.inboxFiles, 2);
  assert.equal(details.readings[0].text, 'Friday');
  assert.equal(details.readings[1].value, 'mon');
  assert.deepEqual(details.liveBindings, data(f.ledger).live);
  assert.deepEqual(details.guides, data(f.ledger).guides);
  assert.deepEqual(details.references[0].passages, ['Selected line.\r']);
  assert.equal(details.works[0].note, f.moved);
  assert(!existsSync(f.root));
  assert.equal(read(f.registry), before);
  const { backup, runtime } = f.apply('upgrade', f.args);
  assert.equal(read(backup), before);
  assert.match(backup, /before-0\.9-[0-9a-f]+\.json$/);
  assert.deepEqual(snapshot(f.from), original);
  const copied = snapshot(f.root);
  for (const [file, hash] of Object.entries(original)) {
    if (
      file.startsWith('Sources/') ||
      file === f.moved ||
      (file.startsWith('Inbox/') && file !== 'Inbox/README.md')
    )
      assert.equal(copied[file], hash, file);
  }
  const state = data(join(f.root, ledgerName));
  assert.equal(state.schema, 10);
  assert.deepEqual(state.guides, details.guides);
  assert.deepEqual(state.live, details.liveBindings);
  assert(!('readings' in state));
  assert.deepEqual(state.documents, []);
  assert.deepEqual(f.run('status').connections, []);
  assert.throws(() => f.run('context', { work, by: f.connection.id, generation: f.connection.generation }));
  assert.equal(f.run('weekly').memos.find((m) => m.memo === f.memo.memo).status, 'held');
  const { connection } = f.apply('connect', { id: 'reader', host: 'local', works: [work], roles: ['read'] });
  const auth = { work, by: connection.id, generation: connection.generation };
  const get = (action, args = {}) =>
    JSON.parse(
      execFileSync(process.execPath, [runtime, action], {
        input: JSON.stringify({ ...auth, ...args }),
        cwd: f.home,
        env: { HOME: f.home, PATH: process.env.PATH },
      }),
    );
  assert.deepEqual(get('context'), f.prior);
  assert.equal(get('sources', { library: 'manual', key: '0001' }).pages[0].text, 'Selected line.\r');
  const note = join(f.root, f.moved);
  write(note, read(note).replace('Friday', 'Saturday').replace('\r\nmon\r\n', '\r\nthu\r\n'));
  const current = get('context');
  assert.match(current.text, /Saturday/);
  assert.match(current.text, /Send on Thursday/);
  assert.doesNotMatch(current.text, /Unpublished draft|Private line|Send on Monday/);
  assert.notEqual(current.revision, f.prior.revision);
  assert.deepEqual(snapshot(f.from), original);
});

test('0.8 preview binds private note bytes too and preserves a stopped choice without restoring stale text', (t) => {
  const f = legacy(t);
  const preview = f.run('upgrade', f.args);
  const registration = read(f.registry);
  write(f.note, read(f.note).replace('Unpublished draft.', 'Edited draft.'));
  assert.throws(() => f.run('upgrade', { ...f.args, confirm: preview.confirm }), /changed/);
  assert(!existsSync(f.root));
  assert(!existsSync(preview.details.backup));
  assert.equal(read(f.registry), registration);
  write(f.note, read(f.note).replace('\r\nmon\r\n', '\r\nunknown\r\n'));
  assert.equal(f.run('upgrade', f.args).details.readings[1].unavailable, true);
  f.apply('upgrade', f.args);
  const context = f.run('context', { work });
  assert.equal(context.blocked, true);
  assert.doesNotMatch(context.text, /Send on Monday/);
  assert.equal(read(join(f.root, f.moved)), read(f.note));
});

test('a detached 0.8 upgrade leaves old host settings, connections, and notes byte-for-byte intact', (t) => {
  const f = legacy(t);
  const settings = join(f.home, '.claude/settings.json');
  write(settings, { hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'unrelated' }] }] } });
  const old = data(f.registry);
  old.connections.push({ id: 'original', host: 'claude', delivery: 'hook', path: dirname(settings) });
  write(f.registry, old);
  const before = snapshot(f.home);
  assert.throws(() => f.run('upgrade', f.args), /detached copy/);
  const sandbox = join(f.base, 'secondary');
  mkdirSync(sandbox, { mode: 0o700 });
  const { run, apply } = device(sandbox);
  const root = join(sandbox, 'New');
  const result = apply('upgrade', { from: f.from, root });
  assert.equal(result.backup, null);
  assert.deepEqual(run('status').connections, []);
  assert.deepEqual(run('context', { work }), f.prior);
  assert(!existsSync(join(sandbox, '.claude')));
  assert.deepEqual(snapshot(f.home), before);
});
