import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { paths } from '../src/install.mjs';

const src = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const report = { task: 'Write the weekly report', checks: { before: [['keyboard', 'refund']], endsWith: 'Owner: Jay' } };
const fixture = t => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'tactpin-loop-')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const { brain, runtime } = paths(home);
  const env = { HOME: home, PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const site = (name, ...flags) => {
    const root = join(home, name, 'app');
    execFileSync('git', ['init', '-q', '--template=', root], { env });
    const run = (action, args = [], input = '', code = 0) => {
      const entry = action === 'setup' ? src : join(runtime, 'cli.mjs');
      const p = spawnSync(process.execPath, [entry, action, '--agent', 'claude', '--project', root, ...args],
        { env, cwd: home, input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8' });
      assert.equal(p.status, code, action + ' ' + p.stderr);
      return code === 1 ? p.stderr : JSON.parse(p.stdout);
    };
    const boot = ['--id', name, '--mode', 'new-bot', ...flags];
    const preview = run('setup', boot);
    run('setup', [...boot, '--apply'], '', 1);
    assert.equal(existsSync(join(brain, 'areas', name + '.md')), false);
    run('setup', [...boot, '--apply', '--confirm', preview.confirm]);
    const add = (text, topic = 'closing', source = 'manual', kind = 'decision', code = 0) =>
      run('inbox', [], { topic, text, source, kind }, code);
    const choose = (id, choice, confirm, code = 0) => run('resolve', ['--item', id, '--choice', choice,
      ...(confirm ? ['--confirm', confirm] : [])], '', code);
    const review = id => run('review', ['--item', id]);
    return { root, brain, run, add, choose, review, ctx: () => run('context') };
  };
  return site;
};

test('decisions: isolated, deduplicated, reviewed before delivery, replaced and retired', t => {
  const site = fixture(t), a = site('orchard'), b = site('desk');
  const { id } = a.add('Owner: Jay');
  const dup = a.add('Owner: Jay', 'closing', 'second');
  assert.equal(dup.id, id);
  assert.equal(dup.sources, 2);
  assert.notEqual(b.add('Owner: Jay').id, id);
  const alternative = a.add('Owner: Han').id;
  assert.notEqual(id, alternative);
  const otherToken = a.review(alternative).confirm;
  assert.match(a.choose(id, 'project', null, 1), /confirmation/);
  b.choose(id, 'project', a.review(id).confirm, 1);
  assert.doesNotMatch(a.ctx().text, /Owner:/);
  a.choose(id, 'project', a.review(id).confirm);
  assert.match(a.ctx().text, /Owner: Jay/);
  assert.doesNotMatch(b.ctx().text, /Owner:/);
  a.choose(alternative, 'project', otherToken, 1);
  a.choose(alternative, 'project', a.review(alternative).confirm);
  assert.doesNotMatch(a.ctx().text, /Owner: Jay/);
  assert.match(a.ctx().text, /Owner: Han/);
  a.choose(alternative, 'retire', a.review(alternative).confirm);
  assert.doesNotMatch(a.ctx().text, /Owner:/);
});

test('once is consumed exactly once, never promoted, and no answer text is logged', t => {
  const a = fixture(t)('shop');
  const { id } = a.add('Use the reverse order just today.');
  a.choose(id, 'once');
  a.choose(id, 'project', 'forged', 1);
  const job = a.run('delegate', [], { ...report, once: id });
  assert.match(job.prompt, /reverse order/);
  assert.doesNotMatch(job.prompt, /Owner: Jay/);
  a.run('delegate', [], { ...report, once: id }, 1);
  assert.doesNotMatch(a.ctx().text, /reverse order/);
  const output = 'keyboard refund private-response\nOwner: Jay';
  assert.equal(a.run('verify', ['--task', job.id], output).ok, true);
  a.run('verify', ['--task', job.id], output, 1);
  assert.doesNotMatch(readFileSync(join(a.brain, 'inbox/shop.json'), 'utf8'), /private-response/);
});

test('evidence policy is opt-in, exact and restricted to the named source', t => {
  const site = fixture(t), a = site('shop', '--auto-facts'), b = site('desk');
  const source = 'docs/tactpin-facts.md';
  for (const { root } of [a, b]) {
    mkdirSync(join(root, 'docs'));
    writeFileSync(join(root, source), 'Retention is seven days.\n');
    writeFileSync(join(root, 'other.md'), 'Draft');
  }
  a.add('Absent', 'days', source, 'fact', 1);
  a.add('Draft', 'days', '../outside.txt', 'fact', 1);
  assert.equal(a.add('Draft', 'preview', 'other.md', 'fact').status, 'open');
  assert.equal(a.add('Retention is seven days.', 'days', source, 'fact').status, 'applied');
  assert.match(a.ctx().text, /seven days/);
  const rec = b.add('Retention is seven days.', 'days', source, 'fact');
  assert.equal(rec.status, 'open');
  const token = b.review(rec.id).confirm;
  writeFileSync(join(b.root, source), 'Retention is seven days.\nNew clause\n');
  b.choose(rec.id, 'project', token, 1);
  assert.doesNotMatch(b.ctx().text, /seven days/);
  rmSync(join(a.root, source));
  const applied = a.run('queue').find(i => i.status === 'applied');
  a.choose(applied.id, 'retire', a.review(applied.id).confirm);
});

test('stale dispatch and a failed answer open scoped gaps, corrected output passes', t => {
  const a = fixture(t)('shop');
  const task = a.run('delegate', [], report);
  const item = a.add('Owner: Jay');
  const approved = a.choose(item.id, 'project', a.review(item.id).confirm);
  assert.notEqual(approved.revision, task.revision);
  a.run('delegate', ['--observed', task.revision], report, 1);
  const stale = a.run('verify', ['--task', task.id], 'keyboard refund Owner: Jay', 2);
  assert.deepEqual(stale.failures, ['stale']);
  const retry = a.run('delegate', ['--observed', approved.revision], report);
  const failed = a.run('verify', ['--task', retry.id], 'refund keyboard', 2);
  assert.equal(failed.ok, false);
  const gap = a.run('queue').find(i => i.source === 'task:' + retry.id);
  a.run('inbox', [], { kind: 'decision', gap: gap.id, text: 'Keyboard first.', topic: 'priority', source: 'correction' });
  assert.equal(a.run('status').gaps, 1);
  const final = a.run('delegate', [], report);
  assert.equal(a.run('verify', ['--task', final.id], 'keyboard then refund\nOwner: Jay').ok, true);
  assert.deepEqual(a.run('status').tasks, { total: 3, pending: 0, passed: 1, stale: 1, failed: 1 });
});

test('over-budget promotion leaves the previous revision and the open proposal intact', t => {
  const a = fixture(t)('shop');
  const map = join(a.brain, 'areas/shop.md');
  writeFileSync(map, 's'.repeat(2650));
  const { confirm } = a.run('review-map');
  a.run('review-map', ['--confirm', confirm]);
  const old = a.ctx();
  const item = a.add('a'.repeat(400));
  a.choose(item.id, 'project', a.review(item.id).confirm, 1);
  assert.equal(a.ctx().revision, old.revision);
  assert.equal(a.run('queue')[0].status, 'open');
});
