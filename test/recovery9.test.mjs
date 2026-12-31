import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { command } from '../src/engine.mjs';
import { disk, ledgerName, locked, sha } from '../src/vault.mjs';

// Only the disposable subprocess is instrumented. The parent chooses exact
// file boundaries so the assertions don't depend on timing or process speed.
const killAtBoundary = `
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename } from 'node:path';
const stop = phase => {
  if (phase === process.env.TEST_CRASH) process.kill(process.pid, 'SIGKILL');
};
for (const method of ['linkSync', 'openSync', 'renameSync', 'unlinkSync']) {
  const original = fs[method];
  fs[method] = (...args) => {
    const result = original(...args);
    const file = args[method === 'renameSync' || method === 'linkSync' ? 1 : 0];
    if (typeof file !== 'string') return result;
    const name = basename(file);
    if (method === 'linkSync') {
      if (name === 'lock') stop('lock');
      if (name.startsWith('reap-')) stop('reaper');
    }
    if (method === 'openSync') {
      if (name === '.pending-commit.tmp') stop('preparing');
      if (name.startsWith('.write-')) {
        stop(file.includes('/Inbox/') ? 'memo-temp' : file.includes('/.tactpin/') ? 'ledger-temp' : 'device-temp');
      }
    }
    if (method === 'renameSync') {
      if (name === 'pending-commit') stop('journal');
      if (file.includes('/Inbox/') && name.endsWith('.md')) stop('memo');
      if (name === 'state.json') stop('ledger');
      if (name === 'device.json') stop('device');
    }
    if (method === 'unlinkSync' && name === 'pending-commit') stop('cleared');
    return result;
  };
}
syncBuiltinESMExports();
`;

const read = (file) => readFileSync(file, 'utf8');
function fixture(t) {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'tactpin recovery '));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const d = disk(home);
  const run = (action, args = {}) => command(home, action, args);
  const work = 'planning';
  const start = { work, title: 'Planning', host: 'local', id: 'writer' };
  const installed = run('start', { ...start, confirm: run('start', start).confirm });
  const { root, runtime, connection } = installed;
  const input = {
    work,
    by: connection.id,
    generation: connection.generation,
    text: 'Test memo',
    requestId: 'note-1',
  };
  const preload = join(home, 'crash.mjs');
  writeFileSync(preload, killAtBoundary, { mode: 0o600 });
  const opts = { cwd: home, env: { HOME: home, PATH: process.env.PATH }, encoding: 'utf8' };
  const lock = join(d.device, 'lock'),
    journal = join(d.device, 'pending-commit');
  const ledger = join(root, ledgerName);
  const pages = () =>
    readdirSync(join(root, 'Inbox'), { recursive: true }).filter(
      (file) => file.endsWith('.md') && file !== 'README.md',
    );
  function crash(phase, method = 'capture', args = input) {
    const child = spawnSync(process.execPath, ['--import', preload, runtime, method], {
      ...opts,
      env: { ...opts.env, TEST_CRASH: phase },
      input: JSON.stringify(args),
      timeout: 15000,
    });
    assert.equal(child.signal, 'SIGKILL', phase + ': ' + child.stderr);
  }
  const send = (args = input) =>
    new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [runtime, 'capture'], opts);
      const out = [],
        err = [];
      child.stdout.on('data', (chunk) => out.push(chunk));
      child.stderr.on('data', (chunk) => err.push(chunk));
      child.on('error', reject);
      child.stdin.on('error', reject);
      child.on('close', (code) =>
        code === 0 ? resolve(JSON.parse(Buffer.concat(out))) : reject(Error(Buffer.concat(err).toString())),
      );
      child.stdin.end(JSON.stringify(args));
    });
  function check(count = 1) {
    const rows = JSON.parse(read(ledger)).memos;
    assert.equal(rows.length, count);
    assert.equal(new Set(rows.map((m) => m.id)).size, count);
    assert.equal(pages().length, count);
    assert.equal(run('weekly').counts.pending, count);
    assert.equal(JSON.parse(read(d.registry)).hash, sha(read(ledger)));
    assert(!existsSync(lock));
    assert(!existsSync(journal));
    for (const m of rows) assert.equal(sha(read(join(root, m.page))), m.hash);
    return rows;
  }
  return { home, d, run, input, crash, send, check, pages, ledger, lock, journal, opts, runtime, root };
}

test('SIGKILL at each capture boundary leaves one receipt and one memo after same-ID retry', (t) => {
  for (const phase of [
    'lock',
    'preparing',
    'journal',
    'memo-temp',
    'memo',
    'ledger-temp',
    'ledger',
    'device-temp',
    'device',
    'cleared',
  ]) {
    const f = fixture(t);
    f.crash(phase);
    assert(existsSync(f.lock), phase);
    f.run('status'); // Even the first read completes a pending commit.
    assert(!existsSync(f.lock), phase);
    const reply = f.run('capture', f.input);
    assert.equal(reply.duplicate, !['lock', 'preparing'].includes(phase), phase);
    const [record] = f.check();
    assert.equal(record.id, reply.memo);
    assert.equal(record.page, reply.page);
    assert.equal(f.run('capture', f.input).memo, record.id);
    assert.throws(() => f.run('capture', { ...f.input, text: 'Different memo' }), { code: 'CAPTURE_ID_CONFLICT' });
    f.check();
  }
});

test('a killed reaper, repeated recovery and five racing writers cannot steal or duplicate work', async (t) => {
  const f = fixture(t);
  f.crash('journal');
  f.crash('reaper');
  f.crash('reaper');
  f.crash('memo');
  f.crash('ledger');
  f.crash('device');
  const replies = await Promise.all([
    f.send(),
    f.send(),
    ...['a', 'b', 'c'].map((requestId) => f.send({ ...f.input, requestId })),
  ]);
  assert.equal(replies[0].memo, replies[1].memo);
  assert.equal(replies[0].duplicate && replies[1].duplicate, true);
  f.check(4);
});

test('an earlier receipt can finish a newer journal without replaying either request', (t) => {
  const f = fixture(t);
  const first = f.run('capture', f.input);
  const second = { ...f.input, requestId: 'note-2', text: 'Second memo' };
  f.crash('ledger', 'capture', second);
  const saved = read(f.journal);
  const replay = f.run('capture', f.input);
  assert.equal(replay.memo, first.memo);
  assert.equal(replay.duplicate, true);
  const [, row] = f.check(2);
  assert.equal(f.run('capture', second).memo, row.id);
  const third = { ...f.input, requestId: 'note-3', text: 'Third memo' };
  f.run('capture', third);
  const ledger = read(f.ledger),
    registry = read(f.d.registry);
  writeFileSync(f.journal, saved, { mode: 0o600, flag: 'wx' });
  assert.throws(() => f.run('capture', second), /conflict/);
  assert.equal(read(f.ledger), ledger);
  assert.equal(read(f.d.registry), registry);
  assert.equal(read(f.journal), saved);
  assert.equal(f.pages().length, 3);
  assert(!existsSync(f.lock));
});

test('a live writer is never reclaimed, and an invalid or linked marker cannot be used as a lock', (t) => {
  const f = fixture(t);
  locked(f.d, () => {
    const before = read(f.lock);
    const result = spawnSync(process.execPath, [f.runtime, 'propose'], {
      ...f.opts,
      input: JSON.stringify({ work: f.input.work, topic: 'Sample', text: 'Keep it.' }),
    });
    assert.equal(JSON.parse(result.stderr).code, 'TACTPIN_BUSY');
    assert.equal(read(f.lock), before);
    assert.equal(statSync(f.lock).mode & 0o077, 0);
  });
  const sentinel = join(f.home, 'untouched');
  writeFileSync(sentinel, 'untouched', { mode: 0o600 });
  symlinkSync(sentinel, f.lock);
  assert.throws(() => f.run('capture', f.input));
  assert.equal(read(sentinel), 'untouched');
  unlinkSync(f.lock);
  f.check(0);
});

test('recovery never overwrites conflicting manual edits, even after the page has been published', (t) => {
  const f = fixture(t);
  f.crash('memo');
  const [page] = f.pages(),
    path = join(f.root, 'Inbox', page);
  const saved = read(path);
  writeFileSync(path, 'Changed by owner');
  assert.throws(() => f.run('capture', f.input), /conflict/);
  assert.equal(read(path), 'Changed by owner');
  assert(existsSync(f.journal));
  writeFileSync(path, saved);
  assert.equal(f.run('capture', f.input).duplicate, true);
  f.check();
});

test('a removed memo after ledger publication is never resurrected during recovery', (t) => {
  const f = fixture(t);
  f.crash('ledger');
  const [page] = f.pages();
  unlinkSync(join(f.root, 'Inbox', page));
  assert.throws(() => f.run('capture', f.input), /conflict/);
  assert.equal(f.pages().length, 0);
  assert(existsSync(f.journal));
});

test('an interrupted decision is finalized from local bytes and never proposed again', (t) => {
  const f = fixture(t);
  f.crash('ledger', 'propose', { work: f.input.work, topic: 'Ordering', text: 'Results before notes.' });
  const questions = () => f.run('questions', { work: f.input.work }).questions;
  assert.equal(questions().length, 1);
  assert.equal(questions()[0].proposals.length, 1);
  assert.equal(f.run('context', { work: f.input.work }).text, '');
  f.check(0);
});

test('a damaged journal or changed registration pauses recovery without overwriting local data', (t) => {
  const f = fixture(t);
  const before = read(f.d.registry);
  f.crash('journal');
  const entry = read(f.journal);
  assert.equal(statSync(f.journal).mode & 0o077, 0);
  writeFileSync(f.journal, entry.replace('Test memo', 'Damaged text'));
  assert.throws(() => f.run('status'), /conflict/);
  assert.equal(read(f.d.registry), before);
  assert.equal(f.pages().length, 0);
  writeFileSync(f.journal, entry);
  writeFileSync(f.d.registry, before + ' ');
  assert.throws(() => f.run('capture', f.input), /conflict/);
  assert.equal(read(f.d.registry), before + ' ');
  assert.equal(f.pages().length, 0);
  writeFileSync(f.d.registry, before);
  assert.equal(f.run('capture', f.input).duplicate, true);
  f.check();
});

// Opt in to the longer release exercise. A single home catches stale receipts,
// old lock markers and leftover pages accumulating across many restarts.
if (process.env.TACTPIN_RECOVERY_STRESS === '1') {
  test('90 forced exits and same-ID retries preserve 90 unique memos', async (t) => {
    const f = fixture(t);
    const stages = [
      'lock',
      'preparing',
      'journal',
      'memo-temp',
      'memo',
      'ledger-temp',
      'ledger',
      'device-temp',
      'device',
      'cleared',
    ];
    let fresh = 0,
      replay = 0;
    for (let index = 0; index < 90; index++) {
      const payload = { ...f.input, requestId: 'id-' + index, text: 'payload-' + index };
      const phase = stages[index % stages.length];
      f.crash(phase, 'capture', payload);
      const result = await f.send(payload);
      assert.equal(result.duplicate, !['lock', 'preparing'].includes(phase));
      if (result.duplicate) replay++;
      else fresh++;
      f.check(index + 1);
      assert.equal(f.run('capture', payload).memo, result.memo);
    }
    assert.deepEqual({ fresh, replay }, { fresh: 18, replay: 72 });
    assert.equal(f.check(90).length, 90);
    assert.deepEqual(
      readdirSync(f.d.device).filter((name) => /^(lock|reap-|\.writer-|\.write-|pending-commit)/.test(name)),
      [],
    );
  });
}
