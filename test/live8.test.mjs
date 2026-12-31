import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  realpathSync,
  cpSync,
  renameSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { command, mcpCall } from '../src/engine.mjs';

const read = (p) => readFileSync(p, 'utf8');
const w = { work: 'board' };
const binding = { ...w, id: 'next', title: '다음 회의', text: 'Tuesday' };
function setup(t) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'live-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const run = (a, i = {}) => command(root, a, i);
  const apply = (a, i) => {
    const p = run(a, i);
    assert(p.preview && p.confirm);
    return run(a, { ...i, confirm: p.confirm });
  };
  const { root: space, connection } = apply('start', {
    ...w,
    host: 'local',
    lang: 'ko',
    title: '주간 보고',
    id: 'reporter',
  });
  const auth = { ...w, by: connection.id, generation: connection.generation };
  apply('work', { work: 'another', title: 'Different' });
  const note = join(space, 'Work', '주간 보고.md');
  const edit = (from, to) => {
    const old = read(note);
    assert(old.includes(from));
    writeFileSync(note, old.replace(from, to));
  };
  return { run, apply, root, space, auth, note, edit };
}

test('live excerpts follow a save, not unrelated edits, and refresh context, MCP, receipts and outstanding decisions', (t) => {
  const { run, apply, auth, note, edit, space, root } = setup(t);
  const before = read(note);
  const p = run('live', binding);
  assert.equal(read(note), before);
  assert(!run('context', auth).text.includes('Tuesday'));
  assert.throws(() => run('live', { ...binding, confirm: p.confirm, id: 'other' }));
  apply('live', binding);
  assert.match(read(join(space, 'Start.md')), /다음 회의/);
  const readCtx = () => run('context', auth);
  const fromMcp = () =>
    mcpCall(root, auth.by, auth.generation, 'sources', { ...w, library: '@live', key: 'next' }).pages[0].text;
  const prior = readCtx();
  assert.equal(fromMcp(), 'Tuesday');
  const task = run('delegate', { ...w, to: auth.by, task: 'Draft', observed: prior.revision });
  run('ack', { ...auth, revision: prior.revision });
  writeFileSync(note, 'Owner only content\n', { flag: 'a' });
  assert.equal(readCtx().revision, prior.revision);
  const temp = note + '.tmp';
  writeFileSync(temp, read(note).replace('Tuesday', 'Friday'));
  renameSync(temp, note);
  const latest = readCtx();
  assert.match(latest.text, /Friday/);
  assert.doesNotMatch(latest.text, /Tuesday|Owner only/);
  assert.notEqual(latest.revision, prior.revision);
  assert.equal(fromMcp(), 'Friday');
  assert.equal(run('health', w).connections[0].received, 'stale');
  assert.throws(() => run('ack', { ...auth, revision: prior.revision }), /latest/);
  assert.throws(() => run('delegate', { ...w, to: auth.by, task: 'Draft', observed: prior.revision }), /Stale/);
  assert.equal(run('verify', { ...w, task: task.task, output: 'Tuesday' }).status, 'stale');
  assert.match(run('delegate', { ...w, to: auth.by, task: 'Draft' }).prompt, /Friday/);
  assert.doesNotMatch(read(join(space, '.tactpin/state.json')), /Friday|Owner only/);
  assert.doesNotMatch(run('context', { work: 'another' }).text, /Friday/);
  assert.throws(() => run('sources', { work: 'another', library: '@live', key: 'next' }));
  assert.throws(() => run('live', { ...auth, ...binding, revoke: true }));
  edit('Friday', '/Users/example/file');
  assert(readCtx().live[0].unavailable);
  assert.doesNotMatch(readCtx().text, /example|Friday/);
  apply('live', { ...w, id: 'next', revoke: true });
  assert(!readCtx().live);
  assert.match(read(note), /example/);
});

test('selecting an existing line keeps private neighbors outside the block and refuses overlapping selections', (t) => {
  const { apply, run, auth, note, edit } = setup(t);
  const first = read(note).split('\n').length + 1;
  writeFileSync(note, 'Do not share\nRead only this line\nPrivate tail\n', { flag: 'a' });
  const choose = { ...w, id: 'share', title: 'Brief', first, last: first };
  const plan = run('live', choose);
  edit('Private tail', 'Edited tail');
  assert.throws(() => run('live', { ...choose, confirm: plan.confirm }), /Preview changed/);
  apply('live', choose);
  const ctx = run('context', auth);
  assert.match(ctx.text, /Read only this line/);
  assert.doesNotMatch(ctx.text, /Do not share|tail/);
  assert.throws(() => run('live', { ...choose, id: 'inner', first: first + 1, last: first + 1 }));
  edit('Read only this line', '<!-- tactpin:share -->\nWrong');
  assert(run('context', auth).live[0].unavailable);
  assert(run('weekly').issues.some((i) => i.reason === 'unavailable-live-block'));
});

test('preapproved choices update the verification criteria immediately, invalid choices pause delegation', (t) => {
  const { run, apply, auth, edit } = setup(t);
  apply('live', {
    ...w,
    id: 'ordering',
    title: 'Order',
    kind: 'choice',
    text: 'risk',
    choices: [
      { value: 'risk', text: 'Risks first', checks: { startsWith: 'Risk' } },
      { value: 'done', text: 'Completions first', checks: { startsWith: 'Done' } },
    ],
  });
  const trial = (output) => {
    const task = run('delegate', { ...w, to: auth.by, task: 'Report' });
    return run('verify', { ...w, task: task.task, output }).status;
  };
  assert.equal(trial('Risk list'), 'passed');
  edit('\nrisk\n', '\ndone\n');
  assert.match(run('context', auth).text, /Completions first/);
  assert.equal(trial('Risk list'), 'failed');
  assert.equal(trial('Done today'), 'passed');
  edit('\ndone\n', '\nDelete all files\n');
  const blocked = run('context', auth);
  assert(blocked.blocked);
  assert(!blocked.text.includes('Delete all files'));
  assert.throws(() => trial('Done'), /unavailable/);
  edit('Delete all files', 'done');
  assert.equal(trial('Done now'), 'passed');
});

test('owner correction is one exact-work action, and stale note proposals cannot be confirmed', (t) => {
  const { run, apply, auth, note, edit } = setup(t);
  const data = { ...w, topic: 'Order', text: 'Show the meeting date first.' };
  assert.throws(() => run('correct', { ...data, ...auth }));
  assert.throws(() => run('correct', { ...data, works: ['board', 'another'] }));
  const pending = run('correct', data);
  assert.equal(run('questions', w).questions.length, 0);
  assert.throws(() => run('correct', { ...data, text: 'A different sentence.', confirm: pending.confirm }));
  const c = apply('correct', data);
  assert.match(run('context', auth).text, /meeting date/);
  assert.equal(run('questions', w).questions.length, 0);
  apply('correct', { ...data, text: 'Show action items first.' });
  assert.doesNotMatch(run('context', auth).text, /meeting date/);
  apply('retire', { ...w, rule: c.rule, restore: 1 });
  assert.match(run('context', auth).text, /meeting date/);
  const line = read(note).split('\n').length;
  writeFileSync(note, '09:30', { flag: 'a' });
  const q = run('note', { ...w, topic: 'Time', first: line, last: line });
  const request = { ...w, question: q.question, proposal: q.proposal, choice: 'always' };
  const p = run('resolve', request);
  edit('09:30', 'Canceled');
  assert.throws(() => run('resolve', { ...request, confirm: p.confirm }), /note changed/);
  assert(!run('context', auth).text.includes('09:30'));
});

test('restoring a copy binds current readings, drops connections and rechecks after another edit', (t) => {
  const { run, apply, space, root } = setup(t);
  apply('live', binding);
  const other = join(root, 'separate'),
    copy = join(other, 'Tactpin');
  mkdirSync(other);
  cpSync(space, copy, { recursive: true });
  const req = () => command(other, 'restore', { root: copy });
  const p = req();
  assert.equal(p.details.readings[0].text, 'Tuesday');
  const page = join(copy, 'Work', '주간 보고.md');
  writeFileSync(page, read(page).replace('Tuesday', 'Monday'));
  assert.throws(() => command(other, 'restore', { root: copy, confirm: p.confirm }), /Preview changed/);
  command(other, 'restore', { root: copy, confirm: req().confirm });
  assert.equal(command(other, 'status', {}).connections.length, 0);
  assert.match(command(other, 'context', w).text, /Monday/);
  assert.match(run('context', w).text, /Tuesday/);
});

test('manual multi-work registrations cannot use one MCP process to switch work', (t) => {
  const { apply, root } = setup(t);
  const c = apply('connect', { host: 'claude', id: 'both', works: ['board', 'another'] }).connection;
  assert.throws(() => mcpCall(root, c.id, c.generation, 'context', w), /single work/);
  const d = apply('connect', { host: 'claude', id: 'one', works: ['board'] }).connection;
  assert.throws(() => mcpCall(root, d.id, d.generation, 'context', { work: 'another' }));
  assert.equal(mcpCall(root, d.id, d.generation, 'context', w).work, 'board');
});
