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
  "import { createHash } from 'node:crypto';",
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
  "    if (cmd !== 'close-if-current') process.exit(4);",
  "    if (fs.existsSync('edit-during-close')) {",
  "      Object.assign(row,{status:'answered',answer:'No, I changed my mind.'});",
  "      fs.writeFileSync(data, JSON.stringify(rows));",
  "    }",
  "    const snapshot = [row.id,row.source,row.topic,row.question,row.ref,row.status,row.answer ?? null,",
  "      row.answeredAt ?? null,row.updatedAt ?? null,!!row.blocking];",
  "    const digest = createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');",
  "    if (digest !== get('expected') || row.ref !== get('ref')) process.exit(5);",
  "    row.status = get('action') === 'skip' ? 'skipped' : 'applied';",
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
  f.enable({ closePolicy: 'cas' });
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
  f.enable({ closePolicy: 'cas' });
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
  assert.equal(f.sync().conflicts[0].reason, 'ambiguous-row');
  assert.equal(f.rows()[0].status, 'open');
  f.edit(before);
  assert.equal(f.sync().closed, 1);
  assert.equal(f.rows()[0].status, 'skipped');
});

test('the installed CLI supports scheduled sync and revokes consent after final disconnect', t => {
  const f = fixture(t);
  const options = ['--queue-script', f.queueScript, '--close-policy', 'cas', '--at', '00:00', '--days', '1,2,3,4,5,6,7'];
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

function withAnswer(f, message = 'Use the proposed rule.') {
  const { id: item } = f.add('Include the weekly summary.');
  f.sync();
  const [row] = f.rows();
  f.edit([{ ...row, status: 'answered', answer: message }]);
  f.sync();
  return { item, confirm: f.run('review', { item }).confirm };
}

test('a reply edited after review invalidates approval even before another sync', t => {
  const f = fixture(t);
  f.enable();
  const review = withAnswer(f, 'Yes');
  const initial = f.run('context');
  const [existing] = f.rows();
  f.edit([{ ...existing, answer: 'No' }]);
  for (const choice of ['project', 'once', 'reject']) {
    assert.throws(() => f.run('resolve', { ...review, choice }), /answer or status changed/);
  }
  assert.deepEqual(f.run('context'), initial);
  assert.equal(f.rows()[0].status, 'answered');
  assert.equal(f.run('queue')[0].status, 'open');
  assert.deepEqual(f.sync().needsReview, [review.item]);
  const next = f.run('review', { item: review.item });
  assert.notEqual(next.confirm, review.confirm);
  assert.equal(next.interview.answer, 'No');
  f.edit([{ ...existing, answer: 'No', status: 'applied' }]);
  assert.throws(() => f.run('resolve', { ...review, confirm: next.confirm, choice: 'project' }), /answer or status changed/);
});

test('with a legacy queue the bot completes its own questions after local approval', t => {
  const f = fixture(t);
  const preview = f.call({ queueScript: f.queueScript });
  assert.equal(preview.connection.closePolicy, 'bot');
  assert.throws(() => f.enable({ closePolicy: 'unconditional' }), /close-policy/);
  assert.throws(() => f.call({ queueScript: f.queueScript, closePolicy: 'cas', apply: true, confirm: preview.confirm }), /confirm/);
  f.enable();
  const review = withAnswer(f);
  f.run('resolve', { ...review, choice: 'project' });
  const [before] = f.rows();
  const pending = f.sync();
  assert.deepEqual(pending.pendingClose,
    [{ externalId: before.id, action: 'apply', ref: before.ref, items: [review.item] }]);
  assert.equal(pending.closed, 0);
  assert.deepEqual(f.rows(), [before]);
  f.edit([{ ...before, status: 'applied' }]);
  const done = f.sync();
  assert.deepEqual(done.pendingClose, []);
  assert.deepEqual(done.needsReview, []);
  assert.equal(f.run('queue')[0].interview.status, 'applied');
});

test('an answer changed between approval and closing cannot be consumed by either policy', t => {
  for (const closePolicy of ['bot','cas']) {
    const f = fixture(t);
    f.enable({ closePolicy });
    const review = withAnswer(f, 'Yes');
    f.run('resolve', { ...review, choice: 'project' });
    const [before] = f.rows();
    f.edit([{ ...before, answer: 'No' }]);
    for (let n = 0; n < 2; n++) {
      const result = f.sync();
      assert.equal(result.closed, 0);
      assert.equal(result.pendingClose.length, 0);
      assert.deepEqual(result.needsReview, [review.item]);
      assert.equal(result.conflicts[0].reason, 'answer-changed');
      assert.equal(f.rows()[0].status, 'answered');
    }
    const ackConflict = review.item;
    const preview = f.call({ ackConflict });
    assert.equal(preview.lastSeen.answer, 'Yes');
    assert.equal(preview.latest.answer, 'No');
    f.edit([{ ...before, answer: 'Changed again.' }]);
    assert.throws(() => f.call({ ackConflict, confirm: preview.confirm, apply: true }), /Conflict changed/);
    const fresh = f.call({ ackConflict });
    assert(f.call({ ackConflict, confirm: fresh.confirm, apply: true }).applied);
    assert.deepEqual(f.sync().needsReview, []);
    assert.equal(f.rows()[0].answer, 'Changed again.');
    assert.equal(f.rows()[0].status, 'answered');
    assert(f.run('queue')[0].interview.archived);
  }
});

test('a conditional adapter refuses an answer changed inside close-if-current', t => {
  const f = fixture(t);
  f.enable({ closePolicy: 'cas' });
  const review = withAnswer(f);
  f.run('resolve', { ...review, choice: 'project' });
  writeFileSync(join(f.bot, 'edit-during-close'), 'enabled');
  const result = f.sync();
  assert.equal(result.closed, 0);
  assert.equal(result.conflicts[0].reason, 'conditional-close-refused');
  assert.equal(f.rows()[0].answer, 'No, I changed my mind.');
  assert.equal(f.rows()[0].status, 'answered');
  assert.equal(f.sync().conflicts[0].reason, 'answer-changed');
});

test('manual disagreement on a closed row stays visible until explicitly acknowledged', t => {
  const f = fixture(t);
  f.enable();
  const { id: item } = f.add('Consider recent changes.');
  f.sync();
  const [row] = f.rows();
  f.edit([{ ...row, status: 'applied', answer: 'Yes.' }]);
  f.sync();
  f.run('resolve', { item, choice: 'reject' });
  const result = f.sync();
  assert.deepEqual(result.needsReview, [item]);
  assert.equal(result.conflicts[0].reason, 'divergent-resolution');
  assert.equal(f.rows()[0].status, 'applied');
  assert(!f.run('context').text.includes('Consider recent changes.'));
  assert.equal(f.cli('--ack-conflict', item, '--sync').status, 1);
  const preview = f.cli('--ack-conflict', item);
  assert.equal(preview.status, 0, preview.stderr);
  const confirm = JSON.parse(preview.stdout).confirm;
  const ack = f.cli('--ack-conflict', item, '--apply', '--confirm', confirm);
  assert.equal(ack.status, 0, ack.stderr);
  assert.deepEqual(f.sync().conflicts, []);
  assert.equal(f.run('queue')[0].status, 'rejected');
});

test('archiving a matched closed row does not interrupt later exports', t => {
  const f = fixture(t);
  f.enable();
  const review = withAnswer(f);
  f.run('resolve', { ...review, choice: 'project' });
  const [row] = f.rows();
  f.edit([{ ...row, status: 'applied' }]);
  f.sync();
  f.edit([]);
  f.add('Only show the newest delivery.', { topic: 'dispatch' });
  const next = f.sync();
  assert.equal(next.archived, 1);
  assert.equal(next.added, 1);
  assert.deepEqual(next.conflicts, []);
  assert.equal(f.rows().length, 1);
  assert.equal(f.sync().changed, false);
  assert.equal(f.run('queue')[0].interview.archived, true);
});

test('missing active reference is quarantined without replacing it or suppressing other jobs', t => {
  const f = fixture(t);
  f.enable();
  const { id } = f.add('Potential decision.');
  f.sync();
  f.edit([]);
  f.add('Fresh proposal.', { topic: 'new' });
  const actual = f.sync();
  assert.equal(actual.added, 1);
  assert.equal(actual.conflicts[0].reason, 'missing-row');
  assert.deepEqual(actual.needsReview, [id]);
  assert(f.rows()[0].question.includes('Fresh proposal.'));
  const review = f.run('review', { item: id });
  assert.throws(() => f.run('resolve', { item: id, choice: 'project', confirm: review.confirm }), /conflict/);
  assert.equal(f.sync().added, 0);
});

test('escalating an already digested question gives one immediate priority signal', t => {
  const f = fixture(t);
  f.enable();
  const text = 'Awaiting your choice.';
  f.add(text);
  const initial = f.sync();
  assert.equal(initial.due, true);
  f.add(text, { blocking: true });
  const after = f.sync(new Date(2026, 11, 30, 16));
  assert.equal(after.added, 0);
  assert.deepEqual(after.digest, initial.digest);
  assert.equal(f.rows()[0].blocking, true);
  assert.equal(f.sync().due, false);
});

test('an owner correction already in the queue cannot be duplicated or silently adopted', t => {
  const f = fixture(t);
  f.enable();
  const legacy = { id: 'owner123', source: 'owner-correction', topic: 'FOCUS',
    question: 'Original private question', status: 'open', answer: null };
  f.edit([legacy]);
  const { id } = f.add('Owner correction', { source: 'owner-correction' });
  const blocked = f.sync();
  assert.equal(blocked.added, 0);
  assert.equal(blocked.due, false);
  assert.equal(blocked.stats.alreadyInBot, 1);
  assert.equal(blocked.stats.ownerCorrections, 1);
  assert.deepEqual(blocked.needsReview, [id]);
  assert.equal(blocked.conflicts[0].reason, 'possible-duplicate');
  const preview = f.call({ ackConflict: id });
  assert(!JSON.stringify([blocked, preview, f.run('queue')]).includes('Original private question'));
  f.call({ ackConflict: id, apply: true, confirm: preview.confirm });
  assert.equal(f.sync().added, 0);
  assert.deepEqual(f.rows(), [legacy]);
});

test('stale scheduled command cannot silently switch to a newly approved connection at the same path', t => {
  const f = fixture(t);
  const old = f.enable().commands.sync;
  assert(old.includes('--binding'));
  plan({ ...f.opt, remove: true }).apply();
  plan(f.opt).apply();
  const fresh = f.enable().commands.sync;
  assert.notEqual(old, fresh);
  const run = command => spawnSync('/bin/sh', ['-c', command], {
    cwd: f.home, env: { PATH: process.env.PATH, HOME: f.home }, encoding: 'utf8', timeout: 15000,
  });
  f.add('A new pending question.');
  assert.equal(run(old).status, 1);
  assert(!existsSync(f.queue));
  const current = run(fresh);
  assert.equal(current.status, 0, current.stderr);
  assert.equal(JSON.parse(current.stdout).added, 1);
});

test('reconsenting between polling ticks cannot silently redirect a running watcher', async t => {
  const f = fixture(t);
  f.enable();
  const options = { ...f.opt, watch: true, interval: '5' };
  const events = [];
  const pause = async () => {
    assert.equal(events.length, 1);
    const current = f.call({ disconnect: true });
    f.call({ disconnect: true, apply: true, confirm: current.confirm });
    f.enable();
    f.add('A different owner request.');
  };
  await assert.rejects(watchInterviews(options, paths(f.home).brain, pause,
    line => events.push(JSON.parse(line))), /approval changed/);
  assert(!existsSync(f.queue));
  assert.equal(events.length, 1);
});

test('an owner correction contributes one extra weekly metric only when the bot did not count it', t => {
  const f = fixture(t);
  f.enable();
  f.add('One correction.', { source: 'owner-correction' });
  f.add('One correction.', { source: 'another source' });
  f.add('Blocked choice.', { source: 'owner-correction', blocking: true });
  const first = f.sync();
  const rows = f.rows();
  assert.equal(first.stats.ownerCorrections, 2);
  assert.equal(first.stats.additionalInterventions.length, 1);
  assert.equal(first.stats.additionalInterventions[0].externalId, rows[0].id);
  assert.equal(first.stats.blocking, 1);
  assert.deepEqual(f.sync().stats, first.stats);
  rows.push({ id: 'native', source: 'owner-correction', status: 'open', topic: 'another', question: 'One correction.' });
  f.edit(rows);
  const second = f.sync();
  assert.equal(second.stats.alreadyInBot, 1);
  assert.equal(second.stats.additionalInterventions.length, 0);
  assert.equal(second.conflicts.length, 1);
  assert.equal(f.rows().length, 3);
});

test('identical questions in different named workflows remain independent', t => {
  const f = fixture(t);
  f.enable();
  f.add('Same observable text.', { workflow: 'report' });
  f.add('Same observable text.', { workflow: 'handoff' });
  assert.equal(f.sync().added, 2);
  const rows = f.rows();
  assert(rows.some(r => r.question.includes('report / focus')));
  assert(rows.some(r => r.question.includes('handoff / focus')));
});

test('a revoked cron command stays revoked after approval for the same checkout', t => {
  const f = fixture(t);
  const old = f.enable().commands.sync;
  const revoke = f.call({ disconnect: true });
  f.call({ disconnect: true, apply: true, confirm: revoke.confirm });
  const current = f.enable().commands.sync;
  assert.notEqual(old,current);
  f.add('Weekly update.');
  const run = cmd => spawnSync('/bin/sh',['-c',cmd],{env:f.opt.env, cwd:f.home,encoding:'utf8'});
  assert.notEqual(run(old).status,0);
  assert(!existsSync(f.queue));
  assert.equal(JSON.parse(run(current).stdout).added,1);
});
