import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { command } from '../src/engine.mjs';
import { withCaptureLock } from '../src/inbox.mjs';
import { disk, ledgerName } from '../src/vault.mjs';

const read = (file) => readFileSync(file, 'utf8');

function fixture(t) {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'capture writers '));
  t.after(() => rmSync(home, { force: true, recursive: true }));
  const ask = (action, args = {}) => command(home, action, args);
  const apply = (action, args) => {
    const { confirm } = ask(action, args);
    assert.ok(confirm);
    return ask(action, { ...args, confirm });
  };
  const { root, runtime, connection } = apply('start', {
    work: 'shop', title: 'Shop', host: 'local', id: 'one',
  });
  const ledger = () => JSON.parse(read(join(root, ledgerName)));
  const scoped = (c) => ({ work: 'shop', by: c.id, generation: c.generation });
  const writer = (id, works = ['shop']) => scoped(apply('connect', {
    host: 'local', id, works, roles: ['propose'],
  }).connection);
  const auth = scoped(connection);

  // All writers are independent installed CLI processes. No private profile
  // or real queue is inherited by the temporary home.
  function child(body, ...args) {
    return new Promise((resolve, reject) => {
      const sub = spawn(process.execPath, [runtime, ...args], {
        cwd: home, env: { HOME: home, PATH: process.env.PATH },
      });
      const stdout = [], stderr = [];
      sub.stdout.on('data', (chunk) => stdout.push(chunk));
      sub.stderr.on('data', (chunk) => stderr.push(chunk));
      sub.on('error', reject);
      sub.stdin.on('error', reject);
      sub.on('close', (code) => resolve({
        code, out: Buffer.concat(stdout).toString(), err: Buffer.concat(stderr).toString(),
      }));
      sub.stdin.end(body);
    });
  }
  const capture = (args) => child(JSON.stringify(args), 'capture');
  async function mcp(args) {
    const body = [
      { id: 0, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
      { method: 'notifications/initialized' },
      { id: 1, method: 'tools/call', params: { name: 'tactpin_capture', arguments: args } },
    ].map((m) => JSON.stringify({ jsonrpc: '2.0', ...m })).join('\n') + '\n';
    const { code, out, err } = await child(body, 'mcp', auth.by, auth.generation);
    assert.equal(code, 0, err);
    return JSON.parse(out.trim().split('\n').at(-1)).result;
  }
  return { home, root, auth, ledger, ask, apply, writer, capture, mcp };
}

function success({ code, out, err }) {
  assert.equal(code, 0, err);
  return JSON.parse(out);
}

test('five concurrent captures serialize and distinct senders can use the same request ID', async (t) => {
  const { root, ask, ledger, writer, capture } = fixture(t);
  const senders = Array.from({ length: 5 }, (_, i) => writer('bot-' + i));
  const before = ledger().sequence;
  const replies = await Promise.all(senders.map((actor) => capture({
    ...actor, requestId: 'task-18:1', text: 'Note from ' + actor.by,
  })));
  const done = replies.map(success);
  assert.equal(new Set(done.map((r) => r.memo)).size, senders.length);
  for (const [n, result] of done.entries()) {
    assert.equal(result.duplicate, false);
    assert.ok(read(join(root, result.page)).includes('Note from ' + senders[n].by));
  }
  assert.equal(ledger().sequence, before + senders.length);
  assert.equal(ask('weekly').counts.pending, senders.length);
  assert.equal(ask('questions', { work: 'shop' }).questions.length, 0);
});

test('identical concurrent attempts and a later MCP retry reuse one durable receipt', async (t) => {
  const { root, auth, ask, apply, capture, mcp, ledger } = fixture(t);
  const payload = {
    work: auth.work, requestId: 'audit-2026-10:13.2', text: 'Do not copy this text.', source: 'Meeting', topic: 'Order',
  };
  const initial = ledger().sequence;
  const done = (await Promise.all(Array.from({ length: 5 }, () => capture({ ...auth, ...payload })))).map(success);
  assert.equal(new Set(done.map((r) => r.memo)).size, 1);
  assert.equal(new Set(done.map((r) => r.page)).size, 1);
  assert.equal(done.filter((r) => r.duplicate === false).length, 1);
  assert.equal(done.filter((r) => r.duplicate === true).length, 4);
  assert.equal(ledger().sequence, initial + 1);
  const { memo, page } = done[0];
  const file = join(root, page);
  writeFileSync(file, '\nEdit after capture.', { flag: 'a' });
  apply('triage', { work: auth.work, memo, choice: 'archive' });
  const before = ledger();
  const replay = JSON.parse((await mcp(payload)).content[0].text);
  assert.equal(replay.memo, memo);
  assert.equal(replay.duplicate, true);
  assert.equal(ask('weekly').counts.archived, 1);
  assert.deepEqual(ledger(), before);
  assert.ok(read(file).includes('Edit after capture.'));
  for (const value of [payload.requestId, payload.text, auth.generation])
    assert.ok(!JSON.stringify(before).includes(value));
  rmSync(file);
  assert.throws(() => ask('capture', { ...auth, ...payload }), /unavailable/);
  assert(!existsSync(file));
  assert.deepEqual(ledger(), before);
});

test('same ID with different text, topic, or source fails without creating a second memo', async (t) => {
  const { root, auth, ask, ledger, capture, mcp } = fixture(t);
  const payload = { ...auth, requestId: 'claim_1', text: 'First body', topic: 'Policy', source: 'Note' };
  const first = ask('capture', payload);
  const file = join(root, first.page);
  const before = ledger();
  for (const field of ['text', 'topic', 'source']) {
    assert.throws(() => ask('capture', { ...payload, [field]: 'Changed value' }), {
      code: 'CAPTURE_ID_CONFLICT', retryable: false,
    });
  }
  const invalid = { work: auth.work, requestId: payload.requestId, text: 'Changed body' };
  const cli = await capture({ ...auth, ...invalid });
  assert.notEqual(cli.code, 0);
  const rpc = await mcp(invalid);
  assert.equal(rpc.isError, true);
  for (const body of [cli.err, rpc.content[0].text]) {
    const result = JSON.parse(body);
    assert.equal(result.code, 'CAPTURE_ID_CONFLICT');
    assert.equal(result.retryable, false);
    assert(!body.includes(invalid.text));
    assert(!body.includes(payload.text));
  }
  assert.ok(read(file).includes(payload.text));
  assert.deepEqual(ledger(), before);
});

test('contention times out without taking the lock, reporting retryable errors on both transports', async (t) => {
  const { home, auth, ledger, capture, mcp } = fixture(t);
  const lock = join(disk(home).device, 'lock');
  mkdirSync(lock);
  const before = ledger();
  const payload = { work: auth.work, requestId: 'hold:1', text: 'Retry me privately.' };
  const [cli, rpc] = await Promise.all([capture({ ...auth, ...payload }), mcp(payload)]);
  assert.notEqual(cli.code, 0);
  assert.equal(rpc.isError, true);
  for (const body of [cli.err, rpc.content[0].text]) {
    const result = JSON.parse(body);
    assert.equal(result.code, 'TACTPIN_BUSY');
    assert.equal(result.retryable, true);
    assert.ok(result.retryAfterMs > 0);
    assert(!body.includes(payload.text));
  }
  assert.deepEqual(ledger(), before);
  assert(existsSync(lock));
  rmSync(lock, { recursive: true });
  const created = success(await capture({ ...auth, ...payload }));
  assert.equal(created.duplicate, false);
  assert.equal(ledger().memos.length, 1);
});

test('a callback error cannot re-enter capture or remove another lock', (t) => {
  const { home } = fixture(t);
  const d = disk(home);
  let calls = 0;
  const error = Object.assign(Error('An error in the callback.'), { code: 'TACTPIN_BUSY' });
  assert.throws(() => withCaptureLock(d, () => { calls++; throw error; }), (e) => e === error);
  assert.equal(calls, 1);
  assert(!existsSync(join(d.device, 'lock')));
});

test('receipt keys are per work and registration; unkeyed captures remain distinct', (t) => {
  const { auth, ask, apply, writer } = fixture(t);
  apply('work', { work: 'events', title: 'Events' });
  const bot = writer('contributor', ['shop', 'events']);
  const common = { requestId: 'task-1', text: 'Private observation' };
  const scoped = (person) => ask('capture', { ...common, ...person });
  const first = scoped(bot);
  assert.equal(scoped(bot).memo, first.memo);
  assert.notEqual(scoped({ ...bot, work: 'events' }).memo, first.memo);
  assert.notEqual(scoped({ work: auth.work }).memo, first.memo);
  assert.notEqual(scoped(auth).memo, first.memo);
  apply('disconnect', { id: bot.by });
  const next = writer('contributor');
  assert.throws(() => scoped(bot));
  assert.notEqual(scoped(next).memo, first.memo);
  for (const requestId of [null, 23, [], {}, 'a'.repeat(129), '', '/path', 'x y', 'a\n'])
    assert.throws(() => scoped({ ...next, requestId }), /request ID/);
  for (const retain of [true, false, null]) assert.throws(() => scoped({ ...next, retain }), /retain/);
  const unkeyed = { ...next, requestId: undefined };
  assert.notEqual(scoped(unkeyed).memo, scoped(unkeyed).memo);
});

test('when two bodies race for the same ID, exactly one can win', async (t) => {
  const { root, auth, ledger, capture } = fixture(t);
  const bodies = ['A fresh observation', 'A different observation'];
  const replies = await Promise.all(bodies.map((text) => capture({ ...auth, requestId: 'one', text })));
  const first = replies.findIndex((r) => r.code === 0);
  assert.ok(first !== -1);
  const { page, duplicate } = success(replies[first]);
  assert.equal(duplicate, false);
  const other = replies[1 - first];
  assert.notEqual(other.code, 0);
  assert.equal(JSON.parse(other.err).code, 'CAPTURE_ID_CONFLICT');
  assert.ok(read(join(root, page)).includes(bodies[first]));
  assert.equal(ledger().memos.length, 1);
});

test('invalid lock paths fail without taking or clearing a lock', (t) => {
  const { home, auth, ask, ledger } = fixture(t);
  const before = ledger();
  const lock = join(disk(home).device, 'lock');
  writeFileSync(lock, 'keep this file');
  assert.throws(() => ask('capture', { ...auth, text: 'hello' }), (e) =>
    e.code !== 'TACTPIN_BUSY' && !e.retryable);
  assert.equal(read(lock), 'keep this file');
  assert.deepEqual(ledger(), before);
});
