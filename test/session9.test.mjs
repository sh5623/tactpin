import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { command } from '../src/engine.mjs';
import { digest, disk, ledgerName, sha } from '../src/vault.mjs';
import { outputPath } from '../src/session.mjs';

const work = 'orders',
  id = 'writer',
  session = 'example-host-session-43122';
const read = (path) => readFileSync(path, 'utf8');
const json = (path) => JSON.parse(read(path));
const write = (path, body) => writeFileSync(path, typeof body === 'string' ? body : JSON.stringify(body));
function snapshot(root) {
  return Object.fromEntries(
    readdirSync(root, { recursive: true })
      .filter((p) => statSync(join(root, p)).isFile())
      .map((p) => [p, sha(readFileSync(join(root, p)))]),
  );
}
function setup(t, host = 'claude') {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'session test '));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const profile = join(home, 'profile'),
    a = join(home, 'app'),
    b = join(home, 'other'),
    folder = join(a, 'src');
  for (const dir of [profile, a, b, folder]) mkdirSync(dir, { mode: 0o700 });
  const env = {
    HOME: home,
    PATH: process.env.PATH,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    [host === 'claude' ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME']: profile,
  };
  for (const dir of [a, b]) execFileSync('git', ['-C', dir, 'init', '-q'], { env, stdio: 'pipe' });
  const run = (action, input = {}) => command(home, action, input);
  const apply = (action, input) => run(action, { ...input, confirm: run(action, input).confirm });
  const { root, runtime } = apply('start', {
    work,
    title: 'Private orders',
    id: 'desk',
    host: 'local',
    lang: 'ko',
  });
  apply('work', { work: 'sales', title: 'Private sales' });
  const { connection, link } = apply('connect', {
    id,
    host,
    path: profile,
    delivery: 'hook',
    sharedLauncher: true,
    roles: ['read'],
    works: [work, 'sales'],
    projects: [a, b],
    projectWorks: { [a]: work, [b]: 'sales' },
  });
  apply('live', { work, id: 'day', title: 'Sync', text: 'Tuesday' });
  const args = { id, work, cwd: a, session };
  const check = (input = {}) => run('session', { ...args, ...input });
  const start = (cwd = a, session_id = session) =>
    JSON.parse(
      execFileSync('/bin/sh', ['-c', link.command], {
        cwd,
        env,
        encoding: 'utf8',
        input: JSON.stringify({ cwd, hook_event_name: 'SessionStart', source: 'startup', session_id }),
      }),
    ).hookSpecificOutput?.additionalContext;
  const cli = (input = {}) => {
    const result = spawnSync(process.execPath, [runtime, 'session'], {
      cwd: a,
      env,
      encoding: 'utf8',
      input: JSON.stringify({ ...args, ...input }),
    });
    assert(result.stdout && !result.error, result.stderr);
    const status = JSON.parse(result.stdout);
    assert.equal(result.status, status.ok ? 0 : 1, result.stderr);
    return status;
  };
  const note = join(root, 'Work/Private orders.md');
  const record = outputPath(disk(home), connection, work);
  return { a, b, folder, home, root, run, apply, link, check, start, cli, note, record, connection, args };
}

for (const host of ['claude', 'codex']) {
  test('the installed session check matches the latest exact emission without writing: ' + host, (t) => {
    const f = setup(t, host);
    assert.equal(f.cli().reason, 'missing-output');
    assert.match(f.start(), /Tuesday/);
    const record = json(f.record);
    assert.equal(record.session, digest(session));
    assert(!read(f.record).includes(session));
    const before = snapshot(f.home);
    const expected = { ok: true, reason: null, work, revision: record.revision };
    assert.deepEqual(f.cli(), expected);
    assert.deepEqual(f.check(), expected);
    for (const invalid of ['', '  ', false, null, {}, []])
      assert.equal(f.check({ session: invalid }).reason, 'missing-session');
    assert.equal(f.cli({ session: 'different-session' }).reason, 'session-mismatch');
    assert.equal(f.check({ cwd: f.folder }).reason, 'checkout-mismatch');
    assert.equal(f.check({ cwd: f.b }).reason, 'wrong-work');
    assert.equal(f.check({ cwd: f.home }).ok, false);
    assert.equal(f.check({ cwd: '' }).ok, false);
    assert.throws(() => f.check({ by: id, generation: f.connection.generation }));
    assert.deepEqual(snapshot(f.home), before);
    f.start(f.folder, 'new-session');
    assert.equal(f.cli().reason, 'checkout-mismatch');
    assert.equal(f.cli({ cwd: f.folder, session: 'new-session' }).ok, true);
    f.start(f.a, null);
    assert.equal(f.cli().reason, 'session-mismatch');
  });
}

test('deleting a launcher cannot be hidden by a recent matching receipt', (t) => {
  const f = setup(t);
  f.start();
  assert(f.check().ok);
  write(f.link.settings, {});
  const before = snapshot(f.home);
  const denied = f.cli();
  assert.deepEqual(denied, { ok: false, reason: 'hook-missing', work, revision: json(f.record).revision });
  assert.deepEqual(snapshot(f.home), before);
  assert.throws(() => f.run('delegate', { work, to: id, task: 'Prepare update.', session, cwd: f.a }));
  assert.equal(json(join(f.root, ledgerName)).tasks.length, 0);
});

test('an edit makes the last output stale, and a blocked startup never passes session verification', (t) => {
  const f = setup(t);
  f.start();
  write(f.note, read(f.note).replace('Tuesday', 'Wednesday'));
  assert.equal(f.cli().reason, 'stale-revision');
  assert.match(f.start(), /Wednesday/);
  assert(f.cli().ok);
  f.apply('guide', { work, required: Array.from({ length: 5 }, (_, n) => n + '필'.repeat(250)) });
  assert.match(f.start(), /중지/);
  assert.equal(f.cli().reason, 'blocked-guidance');
  const task = { work, to: id, task: 'Prepare update.', session, cwd: f.a };
  assert.throws(() => f.run('delegate', task));
  assert.equal(json(join(f.root, ledgerName)).tasks.length, 0);
});

test('strict delegation requires a matching hook and session, then stores no raw session ID or path', (t) => {
  const f = setup(t);
  const task = { work, to: id, task: 'Prepare update.', session, cwd: f.a };
  assert.throws(() => f.run('delegate', task));
  f.start();
  for (const changes of [
    { session: 'other' },
    { session: '' },
    { session: undefined },
    { cwd: undefined },
    { cwd: f.folder },
    { cwd: f.b },
    { to: 'desk' },
  ])
    assert.throws(() => f.run('delegate', { ...task, ...changes }));
  const ledger = join(f.root, ledgerName);
  assert.equal(json(ledger).tasks.length, 0);
  const accepted = f.run('delegate', task);
  assert.equal(accepted.revision, f.check().revision);
  assert.equal(json(ledger).tasks.length, 1);
  assert(!read(ledger).includes(session));
  assert(!read(ledger).includes(f.a));
});

test('malformed or mismatched output records cannot supply a session check', (t) => {
  const f = setup(t);
  f.start();
  const record = json(f.record);
  for (const value of [
    '{malformed',
    'null',
    {},
    { ...record, work: 'sales' },
    { ...record, event: 'Unknown' },
    { ...record, session: null },
    { ...record, checkout: f.a },
    { ...record, revision: 'wrong' },
  ]) {
    write(f.record, value);
    const report = f.check();
    assert(!report.ok);
    const raw = JSON.stringify(report);
    assert(!raw.includes(f.home) && !raw.includes(session) && !raw.includes('Tuesday'));
  }
});

test('a checkout conflict blocks only that work even when both receipts are current', (t) => {
  const f = setup(t);
  const sales = { work: 'sales', cwd: f.b };
  f.start();
  f.start(f.b);
  assert(f.check().ok && f.check(sales).ok);
  mkdirSync(join(f.b, '.claude'));
  write(join(f.b, '.claude/settings.local.json'), {
    hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'node private/load-context.mjs' }] }] },
  });
  assert.equal(f.cli(sales).reason, 'hook-conflict');
  assert(f.cli().ok);
  assert.throws(() => f.run('delegate', { ...sales, to: id, task: 'Private request.', session }));
  assert(f.run('delegate', { work, cwd: f.a, to: id, task: 'Check open orders.', session }).task);
});
