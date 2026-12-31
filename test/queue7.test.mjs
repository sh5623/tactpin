import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { command } from '../src/engine.mjs';

const start = { work: 'weekly', title: 'Weekly report', lang: 'en', host: 'claude', id: 'writer' };
const w = { work: start.work };
const wording = 'priority\n1. Orders first';
// The same text as the bot stored it earlier, with other width, case and spacing.
const earlier = {
  id: 'n-1',
  source: 'owner-correction',
  topic: 'report order',
  question: ' PRIORITY\r\n１．\u3000orders   FIRST ',
  status: 'answered',
  answer: 'Reply kept by the bot',
};
// A synthetic bot queue. It logs each command and can imitate an adapter that keeps only the text.
const queue = [
  "import fs from 'node:fs';",
  "const [cmd, ...a] = process.argv.slice(2), get = (k) => a[a.indexOf('--' + k) + 1];",
  "fs.appendFileSync('calls.log', cmd + '\\n');",
  "const rows = fs.existsSync('data.json') ? JSON.parse(fs.readFileSync('data.json')) : [];",
  "if (cmd === 'list') console.log(JSON.stringify(rows));",
  "else if (cmd === 'add') {",
  "  const id = 'q-' + (rows.length + 1), question = get('question');",
  "  const keys = { ref: get('ref'), topic: get('topic'), source: get('source') };",
  "  rows.push(fs.existsSync('legacy') ? { id, question } : { id, question, ...keys });",
  "  fs.writeFileSync('data.json', JSON.stringify(rows));",
  '  console.log(id);',
  '} else process.exit(9);',
].join('\n');

function fixture(t, seeded) {
  const folder = mkdtempSync(join(realpathSync(tmpdir()), 'tactpin-queue-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const home = join(folder, 'home'),
    path = join(folder, 'bot'),
    script = join(path, 'queue.mjs'),
    store = join(path, 'data.json');
  mkdirSync(home);
  mkdirSync(path, { mode: 0o700 });
  writeFileSync(join(path, 'SOUL.md'), 'Original');
  writeFileSync(script, queue, { mode: 0o600 });
  if (seeded) writeFileSync(store, JSON.stringify(seeded));
  const run = (action, input = {}) => command(home, action, input);
  const commit = (action, input) => {
    const p = run(action, input);
    assert(p.confirm && p.preview);
    return run(action, { ...input, confirm: p.confirm });
  };
  const { root } = commit('start', start);
  const bot = { id: 'queue', host: 'claude', works: ['weekly'], mode: 'existing-bot', path };
  const c = commit('connect', bot).connection;
  const auth = { ...w, by: c.id, generation: c.generation };
  const q = run('propose', { ...auth, topic: 'priority', text: 'Orders first' });
  const grant = commit('route', { ...w, to: c.id, script }).queue.grant;
  return {
    path,
    store,
    run,
    commit,
    msg: { ...auth, grant, question: q.question },
    rows: () => (existsSync(store) ? JSON.parse(readFileSync(store, 'utf8')) : []),
    calls: () => readFileSync(join(path, 'calls.log'), 'utf8').trim().split('\n'),
    dispatches: () => JSON.parse(readFileSync(join(root, '.tactpin/state.json'), 'utf8')).dispatches,
    // Everything Tactpin keeps for this owner. The bot folder sits outside this home.
    saved: () =>
      readdirSync(home, { recursive: true })
        .map((name) => join(home, name))
        .filter((file) => lstatSync(file).isFile())
        .map((file) => readFileSync(file, 'utf8'))
        .join('\n'),
  };
}
const shape = ({ question, externalId, added, needsReview, pendingClose, approved, status, existing }) => ({
  question,
  externalId,
  added,
  needsReview,
  pendingClose,
  approved,
  status,
  existing,
});

test('an identical bot question from before Tactpin is held for review, never added again or adopted', (t) => {
  const { run, msg, rows, calls, dispatches, saved } = fixture(t, [earlier]);
  const held = {
    question: msg.question,
    externalId: null,
    added: false,
    needsReview: true,
    pendingClose: false,
    approved: false,
    status: 'review-needed',
    existing: ['n-1'],
  };
  const first = run('sync', msg);
  assert.deepEqual(shape(first), held);
  assert.deepEqual(rows(), [earlier]);
  assert.deepEqual(calls(), ['list']);
  const [record] = dispatches();
  assert.match(record.ref, /^tactpin:[0-9a-f]{32}$/);
  assert.deepEqual(record, {
    question: msg.question,
    by: msg.by,
    generation: msg.generation,
    ref: record.ref,
    status: 'review-needed',
    existing: ['n-1'],
  });
  const pending = run('questions', w);
  assert.equal(pending.questions[0].delivery, 'review-needed');
  assert.equal(pending.questions[0].reply, undefined);
  assert.equal(run('context', w).text, '');
  assert(!(JSON.stringify([first, pending]) + saved()).includes(earlier.answer));
  assert.deepEqual(shape(run('sync', msg)), held);
  assert.deepEqual(rows(), [earlier]);
  assert.deepEqual(calls(), ['list', 'list']);
  assert.equal(dispatches().length, 1);
  assert.throws(() => run('claim', msg), /second sender/);
});

test('a hold waits for the owner, and a release never forces a second copy', (t) => {
  const { store, run, commit, msg, rows } = fixture(t, [earlier]);
  const reviewed = { ...w, question: msg.question, reviewed: true };
  assert.equal(run('sync', msg).status, 'review-needed');
  assert.throws(() => run('release', { ...w, question: msg.question }), /Inspect/);
  commit('release', reviewed);
  assert.equal(run('questions', w).questions[0].delivery, 'pending');
  assert.equal(run('sync', msg).status, 'review-needed');
  assert.deepEqual(rows(), [earlier]);
  // The bot retires its own row. The earlier hold still needs the owner.
  writeFileSync(store, '[]');
  const waiting = run('sync', msg);
  assert.equal(waiting.status, 'review-needed');
  assert.equal(waiting.added, false);
  assert.deepEqual(waiting.existing, ['n-1']);
  assert.deepEqual(rows(), []);
  commit('release', reviewed);
  assert.deepEqual(shape(run('sync', msg)), {
    question: msg.question,
    externalId: 'q-1',
    added: true,
    needsReview: false,
    pendingClose: false,
    approved: false,
    status: 'queued',
    existing: undefined,
  });
  assert.equal(run('questions', w).questions[0].delivery, 'queued');
  assert.equal(rows()[0].question, wording);
});

test('different wording and ambiguous titles do not stop a new delivery', (t) => {
  const others = [
    { id: 'n-1', source: 'owner-correction', question: wording + ' today' },
    { id: 'n-2', source: 'owner-correction', topic: wording },
    { id: 'n-3', source: 'owner-correction', question: 'priority' },
    { id: 'n-4', source: 'owner-correction', question: 'Orders first' },
    { id: 't-1', source: 'tactpin', topic: 'tactpin-other', ref: 'tactpin:' + '0'.repeat(32), question: wording + ' tomorrow' },
  ];
  const { run, msg, rows } = fixture(t, others);
  const sent = run('sync', msg);
  assert.equal(sent.added, true);
  assert.equal(sent.status, 'queued');
  assert.equal(sent.externalId, 'q-6');
  assert.equal(sent.existing, undefined);
  assert.deepEqual(rows().slice(0, others.length), others);
  assert.equal(rows().length, others.length + 1);
});

test('a different Tactpin installation with the same question cannot cause a duplicate or import its answer', (t) => {
  const foreign = { ...earlier, source: 'tactpin', topic: 'tactpin-retired', ref: 'tactpin:' + '0'.repeat(32) };
  const { run, msg, rows, calls, saved } = fixture(t, [foreign]);
  for (let i = 0; i < 2; i++) {
    const result = run('sync', msg);
    assert.equal(result.status, 'review-needed');
    assert.equal(result.added, false);
    assert.equal(result.externalId, null);
    assert.deepEqual(result.existing, [foreign.id]);
    assert.equal(result.matchCount, 1);
  }
  assert.deepEqual(calls(), ['list', 'list']);
  assert.deepEqual(rows(), [foreign]);
  assert(!saved().includes(foreign.answer));
});

test('a hold names at most eight matching rows, also without a Tactpin source or reference field', (t) => {
  const copies = Array.from({ length: 10 }, (_, n) => ({
    id: 'n-' + n,
    question: wording,
    ref: n % 2 ? 'bot:' + n : null,
  }));
  const { run, msg, rows, dispatches } = fixture(t, [...copies, { ...copies[0], source: 'tactpin' }]);
  const ids = copies.slice(0, 8).map((row) => row.id);
  assert.deepEqual(run('sync', msg).existing, ids);
  assert.deepEqual(dispatches()[0].existing, ids);
  assert.equal(rows().length, 11);
});

test('an adapter that drops the reference receives one copy, then a hold instead of more', (t) => {
  const { path, run, msg, rows, calls } = fixture(t);
  writeFileSync(join(path, 'legacy'), '');
  assert.throws(() => run('sync', msg), /Unconfirmed/);
  assert.deepEqual(rows(), [{ id: 'q-1', question: wording }]);
  for (let n = 0; n < 2; n++) {
    const held = run('sync', msg);
    assert.equal(held.status, 'review-needed');
    assert.equal(held.added, false);
    assert.equal(held.externalId, null);
    assert.deepEqual(held.existing, ['q-1']);
  }
  assert.deepEqual(rows(), [{ id: 'q-1', question: wording }]);
  assert.deepEqual(calls(), ['list', 'add', 'list', 'list', 'list']);
});

test('an earlier answer is never applied or closed, also after the owner decides in Tactpin', (t) => {
  const { run, commit, msg, rows, calls, saved } = fixture(t, [earlier]);
  assert.equal(run('sync', msg).approved, false);
  commit('resolve', { ...w, question: msg.question, choice: 'keep' });
  assert.equal(run('context', w).text, '');
  assert.throws(() => run('sync', msg), /closed/);
  assert.deepEqual(rows(), [earlier]);
  assert.deepEqual(calls(), ['list', 'list']);
  assert(!saved().includes(earlier.answer));
});

test('a new question is still mirrored once, and a later copy in the bot never rewrites that delivery', (t) => {
  const { store, run, commit, msg, rows } = fixture(t);
  const queued = {
    question: msg.question,
    externalId: 'q-1',
    added: true,
    needsReview: false,
    pendingClose: false,
    approved: false,
    status: 'queued',
    existing: undefined,
  };
  assert.deepEqual(shape(run('sync', msg)), queued);
  writeFileSync(store, JSON.stringify([...rows(), { ...earlier, question: wording }]));
  assert.deepEqual(shape(run('sync', msg)), { ...queued, added: false });
  const answered = rows();
  answered[0].answer = 'Always';
  writeFileSync(store, JSON.stringify(answered));
  assert.deepEqual(shape(run('sync', msg)), { ...queued, added: false, needsReview: true });
  assert.equal(run('questions', w).questions[0].reply, 'Always');
  assert.equal(run('context', w).text, '');
  commit('resolve', { ...w, question: msg.question, choice: 'keep' });
  assert.deepEqual(shape(run('sync', msg)), { ...queued, added: false, needsReview: true, pendingClose: true });
  assert.deepEqual(rows(), answered);
});

test('a bot question may contain just a proposal, without the generated list prefix', (t) => {
  const { run, msg, rows, calls } = fixture(t, [
    { id: 'a', topic: ' Priority ', question: 'Orders FIRST', status: 'open' },
    { id: 'b', topic: 'unrelated', question: 'Orders first' },
    { id: 'c', topic: 'other', question: 'Is the next step clear？' },
  ]);
  const held = run('sync', msg);
  assert.deepEqual(held.existing, ['a']);
  const q = run('propose', { ...w, topic: 'format', text: 'Is the next step clear?' });
  assert.deepEqual(run('sync', { ...msg, question: q.question }).existing, ['c']);
  assert.equal(rows().length, 3);
  assert(!calls().includes('add'));
});
