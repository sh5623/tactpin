import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync,
  symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { paths, plan } from '../src/install.mjs';
import { interview } from '../src/interviews.mjs';
import { watchInterviews } from '../src/schedule.mjs';
import { workflow } from '../src/workflow.mjs';

// A tiny disposable queue. Its CLI is the only code the bridge may invoke.
const script = [
  "import fs from 'node:fs';",
  "const [cmd, ...argv] = process.argv.slice(2);",
  "const data = 'fixture.json';",
  "const rows = fs.existsSync(data) ? JSON.parse(fs.readFileSync(data)) : [];",
  "const get = key => argv[argv.indexOf('--'+key)+1];",
  "if (process.env.NODE_OPTIONS || process.env.EXTRA_TOKEN) process.exit(8);",
  "if (cmd === 'list') {",
  "  if (argv.join(' ') !== '--status all --json') process.exit(3);",
  "  console.log(JSON.stringify(rows));",
  "} else {",
  "  let row;",
  "  if (cmd === 'add') {",
  "    row = rows.find(r => r.topic === get('topic') && ['open','asked'].includes(r.status));",
  "    if (!row) {",
  "      row = { id:'iq-9-'+rows.length, source:get('source'), topic:get('topic'), question:get('question'),",
  "        recommended:get('recommended'), ref:get('ref'), status:'open', answer:null };",
  "      rows.push(row);",
  "    }",
  "    if (argv.includes('--blocking')) row.blocking = true;",
  "  } else {",
  "    row = rows.find(r => r.id === argv[0]);",
  "    if (cmd === 'skip' && argv[1] === '--reason') row.status = 'skipped';",
  "    else if (cmd === 'apply' && argv[1] === '--to') row.status = 'applied';",
  "    else process.exit(4);",
  "  }",
  "  fs.writeFileSync(data, JSON.stringify(rows));",
  "  if (fs.existsSync('interrupt')) process.exit(9);",
  "  console.log(row.id);",
  "}",
].join('\n');

const clock = new Date(2026, 11, 30, 15);
function fixture(t, mode = 'existing-bot') {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "queue owner's ")));
  t.after(() => rmSync(home, { force: true, recursive: true }));
  const bot = join(home, 'assistant');
  const folder = join(bot, 'scripts/interview');
  mkdirSync(folder, { mode: 0o700, recursive: true });
  writeFileSync(join(bot, 'AGENTS.md'), 'Original');
  const queueScript = join(folder, 'queue.mjs');
  writeFileSync(queueScript, script, { mode: 0o600 });
  const project = join(home, "owner's checkout");
  const agent = 'claude';
  const env = { HOME: home, CLAUDE_CONFIG_DIR: join(home, 'personal profile'),
    GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', PATH: process.env.PATH };
  execFileSync('git', ['init', '--template=', '-q', project], { env });
  const opt = { home, env, project, agent, id: 'shop', mode, botHome: mode === 'existing-bot' ? bot : undefined };
  const { brain, runtime } = paths(home);
  plan(opt).apply();
  const queue = join(bot, 'fixture.json');
  const rows = () => JSON.parse(readFileSync(queue, 'utf8'));
  const edit = value => writeFileSync(queue, JSON.stringify(value));
  const call = (changes = {}, time = clock) => interview({ ...opt, ...changes }, brain, time);
  const enable = (opts = {}) => {
    const preview = call({ queueScript, ...opts });
    return call({ queueScript, ...opts, apply: true, confirm: preview.confirm });
  };
  const run = (cmd, options = {}, data) => workflow(cmd, { ...opt, ...options }, brain, data);
  const add = (text, extra = {}) => run('inbox', {}, { kind: 'decision', source: 'local', topic: 'focus', text, ...extra });
  const sync = time => call({ sync: true }, time);
  const cli = (...args) => spawnSync(process.execPath, [join(runtime, 'cli.mjs'), 'interview',
    '--agent', agent, '--project', project, ...args], { cwd: home, env, encoding: 'utf8', timeout: 15000 });
  return { home, opt, bot, queue, queueScript, rows, edit, call, enable, sync, run, add, cli };
}

test('only an explicit existing bot can approve a queue, without executing it', t => {
  const f = fixture(t), other = fixture(t, 'agent-only');
  const { queueScript } = f;
  assert.equal(f.call().configured, false);
  assert.throws(() => f.sync());
  assert.throws(() => other.enable(), /existing-bot/);
  assert.throws(() => f.call({ queueScript: other.queueScript }), /registered bot/);
  for (const bad of [{ at: '24:00' }, { days: '0' }, { days: '' }, { at: '' }, { days: '7,9' }]) {
    assert.throws(() => f.call({ queueScript, ...bad }), /HH:MM/);
  }
  const preview = f.call({ queueScript, preview: true });
  assert.equal(preview.applied, false);
  assert.match(preview.commands.sync, /--sync$/);
  const apply = { queueScript, apply: true, confirm: preview.confirm };
  assert.throws(() => f.call({ ...apply, at: '14:00' }), /confirm/);
  writeFileSync(queueScript, script + '\n');
  assert.throws(() => f.call(apply), /confirm/);
  f.enable();
  assert.equal(f.call().configured, true);
  assert(!existsSync(f.queue));
  chmodSync(queueScript, 0o660);
  assert.throws(() => f.sync(), /permissions/);
  chmodSync(queueScript, 0o600);
  writeFileSync(queueScript, script);
  assert.throws(() => f.sync(), /changed/);
  rmSync(queueScript);
  symlinkSync(other.queueScript, queueScript);
  assert.throws(() => f.sync(), /unlinked/);
  const revoke = f.call({ disconnect: true });
  f.call({ disconnect: true, apply: true, confirm: revoke.confirm });
  assert.equal(f.call().configured, false);
  assert(!existsSync(f.queue));
});

test('one local digest per question, immediate blocking, safe shell-free question arguments', t => {
  const f = fixture(t);
  f.enable({ at: '15:00', days: '3' });
  f.add('Keep $(touch surprise) and --flags as plain data');
  f.add('Keep $(touch surprise) and --flags as plain data', { source: 'another review' });
  const early = f.sync(new Date(2026, 11, 30, 14, 59));
  assert.equal(early.added, 1);
  assert.equal(early.due, false);
  assert.equal(f.rows().length, 1);
  assert(f.rows()[0].question.includes('$(touch surprise)'));
  assert(!existsSync(join(f.bot, 'surprise')));
  assert.equal(f.call({ due: true }).count, 1);
  assert.deepEqual(f.sync().digest, [f.rows()[0].id]);
  assert.equal(f.sync().changed, false);
  f.add('Different pending decision.');
  assert.equal(f.sync(new Date(2026, 11, 30, 16)).due, false);
  const weekend = new Date(2027, 0, 2, 16);
  assert.equal(f.sync(weekend).due, false);
  f.add('Urgent decision.', { blocking: true });
  const priority = f.sync(weekend);
  assert.equal(priority.due, true);
  assert.equal(priority.digest.length, 1);
  assert.equal(f.rows()[2].blocking, true);
  assert.equal(f.sync(weekend).due, false);
  assert.deepEqual(f.sync(new Date(2027, 0, 6, 15)).digest, [f.rows()[1].id]);
});

test('the preview binds pending questions and the connection only accepts its own profile', t => {
  const f = fixture(t);
  const queueScript = f.queueScript;
  const plan = f.call({ queueScript });
  assert.deepEqual(plan.questions, []);
  f.add('First question');
  assert.throws(() => f.call({ queueScript, apply: true, confirm: plan.confirm }), /confirm/);
  assert.match(f.enable().questions[0].question, /First question/);
  assert.throws(() => f.call({ sync: true, env: { ...f.opt.env, CLAUDE_CONFIG_DIR: join(f.home, 'other profile') } }));
  assert.throws(() => f.call({ sync: true, due: true }));
  assert.throws(() => f.call({ sync: true, queueScript }));
  assert.throws(() => f.call({ sync: true, preview: true }));
  assert.throws(() => f.call({ disconnect: true, queueScript }));
  assert(!existsSync(f.queue));
});

test('a bot-side skip remains visible for review without being added again or published', t => {
  const f = fixture(t);
  f.enable();
  const { id } = f.add('A pending question');
  f.sync();
  const [row] = f.rows();
  f.edit([{ ...row, status: 'skipped' }]);
  assert.deepEqual(f.sync().needsReview, [id]);
  const pending = f.run('queue')[0];
  assert.equal(pending.status, 'open');
  assert.equal(pending.interview.status, 'skipped');
  assert.equal(f.sync().changed, false);
  assert.equal(f.rows().length, 1);
  assert(!f.run('context').text.includes('A pending question'));
});

test('reply changes invalidate review, require approval and never grant permission or auto-publish', t => {
  const f = fixture(t);
  f.enable();
  const { id: item } = f.add('Lead with impact.');
  const initial = f.run('context');
  f.sync();
  const old = f.run('review', { item });
  const rows = f.rows();
  const unrelated = { id: 'unrelated', status: 'answered', source: 'other', answer: 'Another owner’s answer' };
  rows.push(unrelated);
  Object.assign(rows[0], { status: 'answered', answer: 'Received, please show the exact proposal.' });
  f.edit(rows);
  assert.deepEqual(f.sync().needsReview, [item]);
  assert.deepEqual(f.run('context'), initial);
  const updated = f.run('review', { item });
  assert.equal(updated.interview.answer, rows[0].answer);
  assert.equal(updated.text, 'Lead with impact.');
  assert.throws(() => f.run('resolve', { item, choice: 'project', confirm: old.confirm }), /confirmation/);
  f.run('resolve', { item, choice: 'project', confirm: updated.confirm });
  assert.equal(f.sync().closed, 1);
  assert.equal(f.rows()[0].status, 'applied');
  assert.deepEqual(f.rows()[1], unrelated);
  const current = f.run('context');
  assert(current.text.includes('Lead with impact.'));
  assert(!current.text.includes('Received'));
  assert(!JSON.stringify(f.run('queue')).includes(unrelated.answer));
  assert.equal(f.sync().changed, false);
});

test('duplicate verification gaps survive an interrupted export and changed foreign rows are fenced', t => {
  const f = fixture(t);
  f.enable();
  const checks = { includes: ['Private check value'] };
  for (let n = 0; n < 2; n++) {
    const task = f.run('delegate', {}, { task: 'Private task', checks });
    f.run('verify', { task: task.id }, 'Private response');
  }
  const interrupt = join(f.bot, 'interrupt');
  writeFileSync(interrupt, 'yes');
  assert.throws(() => f.sync(), /failed/);
  rmSync(interrupt);
  assert.equal(f.sync().added, 0);
  assert.equal(f.rows().length, 1);
  assert(!JSON.stringify(f.rows()).includes('Private'));
  const ids = f.run('queue').map(item => item.id);
  f.run('resolve', { item: ids[0], choice: 'reject' });
  assert.equal(f.sync().closed, 0);
  f.run('resolve', { item: ids[1], choice: 'reject' });
  const before = f.rows();
  f.edit([{ ...before[0], question: 'Unrelated question' }]);
  assert.throws(() => f.sync(), /ambiguous/);
  assert.equal(f.rows()[0].status, 'open');
  f.edit(before);
  assert.equal(f.sync().closed, 1);
  assert.equal(f.rows()[0].status, 'skipped');
});

test('the installed CLI supports scheduled sync and revokes consent after final disconnect', t => {
  const f = fixture(t);
  const options = ['--queue-script', f.queueScript, '--at', '00:00', '--days', '1,2,3,4,5,6,7'];
  const preview = f.cli(...options, '--preview');
  assert.equal(preview.status, 0, preview.stderr);
  const { confirm } = JSON.parse(preview.stdout);
  const result = f.cli(...options, '--apply', '--confirm', confirm);
  assert.equal(result.status, 0, result.stderr);
  const { commands } = JSON.parse(result.stdout);
  assert.match(commands.watch, / --watch$/);
  const schedule = (command, code) => {
    const res = spawnSync('/bin/sh', ['-c', command], {
      cwd: f.home, env: { PATH: process.env.PATH, HOME: f.bot }, encoding: 'utf8', timeout: 15000,
    });
    assert.equal(res.status, code, res.stderr);
    return JSON.parse(res.stdout);
  };
  assert.equal(schedule(commands.precheck, 1).due, false);
  const { id: item } = f.add('A pending decision.');
  assert.equal(schedule(commands.precheck, 0).count, 1);
  assert(!existsSync(f.queue));
  assert.equal(schedule(commands.sync, 0).added, 1);
  assert.equal(schedule(commands.sync, 0).changed, false);
  assert.equal(schedule(commands.precheck, 1).due, false);
  const [row] = f.rows();
  f.edit([{ ...row, status: 'answered', answer: 'Correct the wording.' }]);
  assert.deepEqual(schedule(commands.sync, 0).needsReview, [item]);
  const review = f.run('review', { item });
  assert.equal(review.interview.answer, 'Correct the wording.');
  f.run('resolve', { item, choice: 'reject' });
  const proposal = f.add('Show the corrected wording.', { source: 'Owner clarification' });
  const approval = f.run('review', { item: proposal.id });
  f.run('resolve', { item: proposal.id, choice: 'project', confirm: approval.confirm });
  assert.equal(schedule(commands.sync, 0).closed, 1);
  assert.equal(f.rows()[0].status, 'skipped');
  assert.equal(f.rows().length, 1);
  assert(f.run('context').text.includes('Show the corrected wording.'));
  assert(!f.run('context').text.includes('Correct the wording.'));
  plan({ ...f.opt, remove: true }).apply();
  assert.equal(f.cli('--sync').status, 1);
  plan(f.opt).apply();
  assert.equal(f.call().configured, false);
});

test('foreground polling rechecks consent between runs and never duplicates delivery', async t => {
  const f = fixture(t);
  f.enable({ at: '00:00', days: '1,2,3,4,5,6,7' });
  for (const args of [['--watch', '--apply'], ['--watch', '--sync'], ['--watch', '--interval', '0'], ['--interval', '50']]) {
    assert.equal(f.cli(...args).status, 1);
  }
  f.add('One scheduled question');
  const runs = [];
  const between = async ms => {
    assert.equal(ms, 5000);
    if (runs.length === 2) {
      const preview = f.call({ disconnect: true });
      f.call({ disconnect: true, apply: true, confirm: preview.confirm });
    }
    assert(runs.length <= 2);
  };
  const options = { ...f.opt, watch: true, interval: '5' };
  await assert.rejects(watchInterviews(options, paths(f.home).brain, between, output => runs.push(JSON.parse(output))),
    /Approve an interview queue/);
  assert.deepEqual(runs.map(r => [r.added, r.due]), [[1, true], [0, false]]);
  assert.equal(f.rows().length, 1);
});
