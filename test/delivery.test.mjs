import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stamp, recordDelivery, deliveryStatus } from '../src/delivery.mjs';

function fixture(t) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'delivery-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const brain = join(root, 'private');
  mkdirSync(brain, { mode: 0o700 });
  const dir = join(brain, 'receipts');
  const props = { id: 'orchard', agent: 'claude', profile: join(root, 'profile'), sessionId: '창-47' };
  const rev = text => stamp(props.id, text, props.agent, props.profile);
  const revision = rev('접근성 우선');
  const updated = rev('환불 우선');
  const save = opts => recordDelivery(brain, { ...props, revision, ...opts });
  const status = opts => deliveryStatus(brain, { ...props, revision, ...opts });
  const file = () => join(dir, readdirSync(dir)[0]);
  return { root, brain, dir, props, revision, updated, save, status, file };
}

test('marker includes project, content, host and profile without ambiguous concatenation', () => {
  const args = ['shop', '접근성 우선', 'claude', 'profile one'];
  const marker = stamp(...args);
  assert.match(marker, /^[a-f0-9]{16}$/);
  assert.equal(stamp(...args), marker);
  for (let i = 0; i < args.length; i++) {
    assert.notEqual(stamp(...args.map((v, j) => j === i ? v + 'b' : v)), marker);
  }
  assert.notEqual(stamp('a', 'bc', 'c', 'd'), stamp('ab', 'c', 'c', 'd'));
});

test('a probe leaves no evidence, an observation only establishes the reported marker', t => {
  const f = fixture(t);
  assert.equal(f.status().state, 'unknown');
  for (const sessionId of [undefined, null, '', ' ', 'bad\ninput', 23, 'a'.repeat(513)]) {
    assert.equal(f.save({ sessionId }), false);
  }
  assert.equal(f.save({ event: 'SubagentStart' }), false);
  assert.equal(f.save({ revision: 'invalid' }), false);
  assert.deepEqual(f.status({ sessionId: undefined, observed: f.revision }),
    { state: 'current', evidence: 'observed' });
  assert.deepEqual(f.status({ sessionId: undefined, observed: f.updated }),
    { state: 'stale', evidence: 'observed' });
  assert(!existsSync(f.dir));
});

test('a parent and a fresh session can hold different revisions', t => {
  const f = fixture(t);
  assert(f.save({ event: 'startup' }));
  assert(f.save({ sessionId: 'fresh', revision: f.updated }));
  assert.equal(f.status({ revision: f.updated }).state, 'stale');
  const fresh = f.status({ sessionId: 'fresh', revision: f.updated });
  assert.equal(fresh.state, 'delivered');
  assert.equal(fresh.evidence, 'hook');
  assert.equal(fresh.event, 'SessionStart');
  assert(Number.isFinite(Date.parse(fresh.deliveredAt)));
  assert.equal(f.status({ observed: f.updated }).state, 'stale');
  assert.equal(f.status({ revision: f.updated, observed: f.updated }).state, 'stale');
  assert(f.save({ event: 'compact', revision: f.updated }));
  const confirmed = f.status({ revision: f.updated, observed: f.updated });
  assert.equal(confirmed.state, 'current');
  assert.equal(confirmed.evidence, 'both');
  assert.equal(confirmed.event, 'compact');
  assert.equal(readdirSync(f.dir).length, 2);
  for (const field of ['agent', 'profile', 'sessionId', 'id']) {
    assert.equal(f.status({ [field]: 'another' }).state, 'unknown');
  }
  assert.equal(f.status({ sessionId: undefined }).state, 'unknown');
});

test('local records contain no session ID, profile path, project ID or map content', t => {
  const f = fixture(t);
  assert(f.save({ event: 'startup', cwd: 'private folder', text: '접근성 우선' }));
  const filename = f.file();
  const body = readFileSync(filename, 'utf8');
  assert.equal(statSync(filename).mode & 0o777, 0o600);
  assert.equal(statSync(f.dir).mode & 0o777, 0o700);
  const output = readdirSync(f.dir)[0] + body + JSON.stringify(f.status({ observed: 'private reply' }));
  for (const value of [...Object.values(f.props), 'private folder', 'private reply', '접근성 우선']) {
    assert(!output.includes(value));
  }
});

test('unsafe paths, malformed receipts and crossed session files fail closed', t => {
  const f = fixture(t);
  const other = join(f.root, 'other');
  mkdirSync(other, { mode: 0o700 });
  symlinkSync(other, f.dir);
  assert.equal(f.save(), false);
  assert.deepEqual(readdirSync(other), []);
  rmSync(f.dir);
  assert(f.save());
  const file = f.file();
  const original = readFileSync(file, 'utf8');
  const valid = JSON.parse(original);
  for (const input of ['{', 'null', 'a'.repeat(513), ...[
    { key: 'wrong' }, { version: 2 }, { revision: 4 }, { time: Infinity }, { event: 'sensitive' },
    { unsolicited: 'private' },
  ].map(data => JSON.stringify({ ...valid, ...data }))]) {
    writeFileSync(file, input);
    assert.equal(f.status().state, 'unknown');
    assert.equal(f.save(), false);
    assert.equal(readFileSync(file, 'utf8'), input);
  }
  writeFileSync(file, original);
  chmodSync(file, 0o644);
  assert.equal(f.status().state, 'unknown');
  assert.equal(f.save(), false);
  const external = join(other, 'external');
  writeFileSync(external, original, { mode: 0o600 });
  for (const link of [linkSync, symlinkSync]) {
    rmSync(file);
    link(external, file);
    assert.equal(f.save(), false);
    assert.equal(f.status().state, 'unknown');
  }
  assert.equal(readFileSync(external, 'utf8'), original);
});

test('only the most recent bounded set of session receipts is retained', t => {
  const f = fixture(t);
  assert(f.save());
  writeFileSync(join(f.dir, 'unrelated.json'), 'keep');
  const incompatible = join(f.dir, '0'.repeat(64) + '.json');
  writeFileSync(incompatible, 'unknown format', { mode: 0o600 });
  for (let i = 0; i < 132; i++) assert(f.save({ sessionId: 'session-' + i }));
  assert.equal(readdirSync(f.dir).length, 130);
  assert.equal(f.status({ sessionId: 'session-131' }).state, 'delivered');
  assert.equal(readFileSync(join(f.dir, 'unrelated.json'), 'utf8'), 'keep');
  assert.equal(readFileSync(incompatible, 'utf8'), 'unknown format');
});
