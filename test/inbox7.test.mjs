import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { command } from '../src/engine.mjs';

function fixture(t) {
  const base = mkdtempSync(join(realpathSync(tmpdir()), 'tactpin-inbox-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const home = join(base, 'home');
  mkdirSync(home);
  const run = (action, input = {}) => command(home, action, input);
  const apply = (action, input) => {
    const preview = run(action, input);
    assert.ok(preview.confirm && preview.preview);
    return run(action, { ...input, confirm: preview.confirm });
  };
  const { root, runtime, connection } = apply('start', {
    work: 'notes', title: '회의록', lang: 'ko', host: 'local', id: 'assistant',
  });
  apply('work', { work: 'plans', title: '기획' });
  const auth = { work: 'notes', by: connection.id, generation: connection.generation };
  return { home, base, run, apply, root, runtime, auth };
}
const work = 'notes';
const read = (file) => readFileSync(file, 'utf8');

test('a worker can leave an editable private memo without sending or proposing anything', (t) => {
  const { root, home, runtime, auth, run, apply } = fixture(t);
  const before = run('context', auth);
  const text = 'Discuss the exception privately.';
  const result = JSON.parse(execFileSync(process.execPath, [runtime, 'capture'], {
    input: JSON.stringify({ ...auth, text, topic: 'Meeting notes', source: 'Minutes' }),
    env: { HOME: home, PATH: process.env.PATH }, cwd: home,
  }));
  assert.match(result.page, /^Inbox\/notes\/\d{4}-\d{2}-\d{2}-[\w-]+\.md$/);
  assert.equal(result.status, 'pending');
  assert.ok(read(join(root, result.page)).includes(text));
  assert.ok(!read(join(root, 'Start.md')).includes(text));
  assert.ok(!read(join(root, '.tactpin/state.json')).includes(text));
  assert.deepEqual(run('context', auth), before);
  assert.equal(run('questions', { work }).questions.length, 0);
  assert.throws(() => run('capture', { ...auth, work: 'plans', text }));
  assert.throws(() => run('capture', { ...auth, generation: 'stale', text }));
  assert.throws(() => run('weekly', auth));
  assert.throws(() => run('triage', { ...auth, memo: result.memo, choice: 'propose', text }));
  const { connection } = apply('connect', { id: 'reader', host: 'other', roles: ['read'], works: [work] });
  assert.throws(() => run('capture', { work, by: connection.id, generation: connection.generation, text }));
  assert.throws(() => run('capture', { work, text: '   ' }));
  assert.throws(() => run('capture', { work, text: 'x'.repeat(16385) }));
  assert.throws(() => run('capture', { work, text, topic: 'title\nwork_id: plans' }));
  assert.throws(() => run('capture', { work, text: 'ghp_' + 's'.repeat(32) }), /credentials/);
  const report = run('weekly', { work });
  assert.equal(report.counts.pending, 1);
  assert.equal(report.memos[0].by, 'assistant');
  assert.equal(run('weekly', { work: 'plans' }).counts.total, 0);
  assert.ok(!JSON.stringify(report).includes(text));
});

test('triage binds the exact reviewed file, then only an explicit owner decision changes work context', (t) => {
  const { root, run, apply, auth } = fixture(t);
  const { memo, page } = run('capture', { ...auth, topic: 'Order', text: 'Sensitive draft' });
  const action = { work, memo, choice: 'propose', text: 'Show next steps first.', checks: { startsWith: 'Next' } };
  assert.throws(() => run('triage', { ...action, text: undefined }));
  assert.throws(() => run('triage', { ...action, work: 'plans' }));
  const preview = run('triage', action);
  assert.equal(preview.details.text, 'Sensitive draft');
  assert.equal(preview.details.proposal.text, action.text);
  assert.equal(run('questions', { work }).questions.length, 0);
  writeFileSync(join(root, page), '\nMore details\n', { flag: 'a' });
  assert.throws(() => run('triage', { ...action, confirm: preview.confirm }), /changed/);
  assert.equal(run('weekly').memos[0].edited, true);
  const result = apply('triage', action);
  assert.equal(result.status, 'proposed');
  assert.throws(() => run('triage', action), /existing proposal/);
  assert.equal(run('questions', { work }).questions.length, 1);
  assert.equal(run('context', auth).text, '');
  apply('resolve', { work, question: result.question, proposal: result.proposal, choice: 'always' });
  assert.match(run('context', auth).text, /Show next steps first/);
  assert.doesNotMatch(run('context', auth).text, /Sensitive draft|More details/);
  const task = run('delegate', { work, to: 'assistant', task: 'Summarize.' });
  assert.equal(run('verify', { work, task: task.task, output: 'Next steps' }).status, 'passed');
  assert.equal(run('weekly').counts.proposed, 1);
  assert.equal(run('context', { work: 'plans' }).text, '');
});

test('handwritten memos can be held and archived without changing the page and reopen on edit', (t) => {
  const { root, run, apply, base } = fixture(t);
  const path = join(root, 'Inbox', 'notes', 'draft.md');
  mkdirSync(join(root, 'Inbox', 'notes'), { recursive: true });
  writeFileSync(path, '---\ncreated: 2010-01-01\nstatus: archived\n---\nPrivate note.');
  const before = read(path);
  const report = run('weekly');
  assert.equal(report.counts.pending, 1);
  assert.ok(report.issues.some((i) => i.reason === 'pending-age'));
  const { memo } = report.memos[0];
  assert.equal(apply('triage', { work, memo, choice: 'held' }).status, 'held');
  assert.equal(apply('triage', { work, memo, choice: 'archive' }).status, 'archived');
  assert.equal(read(path), before);
  assert.equal(run('weekly').counts.archived, 1);
  writeFileSync(path, '\nChanged note', { flag: 'a' });
  assert.equal(run('weekly').counts.pending, 1);
  assert.equal(apply('triage', { work, memo, choice: 'reviewed' }).status, 'reviewed');
  const target = join(base, 'copy'), home = join(base, 'restored');
  mkdirSync(home);
  cpSync(root, target, { recursive: true });
  const p = command(home, 'restore', { root: target });
  command(home, 'restore', { root: target, confirm: p.confirm });
  assert.equal(command(home, 'weekly', {}).counts.reviewed, 1);
  rmSync(path);
  assert.ok(run('weekly').issues.some((i) => i.memo === memo && i.reason === 'missing-memo'));
});

test('weekly check flags duplicate and conflicting topics, missing evidence, links and blocked files', (t) => {
  const { root, run, apply, base } = fixture(t);
  const q = run('propose', { work, topic: 'Order', text: 'Action first' });
  apply('resolve', { work, ...q, choice: 'always' });
  run('capture', { work, topic: 'Order', text: 'Discussion first' });
  run('capture', { work, topic: 'Order', text: 'Discussion     first' });
  const outside = join(base, 'outside.md');
  writeFileSync(outside, 'never include this');
  symlinkSync(outside, join(root, 'Inbox', 'shortcut.md'));
  writeFileSync(join(root, 'Inbox', 'private.md'), 'ghp_' + 's'.repeat(32));
  writeFileSync(join(root, 'Inbox', 'missing.md'), '---\nwork_id: notes\n---\n[[no such page]]');
  writeFileSync(join(root, 'Inbox', 'notes', 'wrong.md'), '---\nwork_id: plans\n---\nnot assigned');
  writeFileSync(join(root, 'Inbox', 'assign.md'), 'Select an area before review');
  const note = join(root, run('status').works.find((w) => w.id === work).note);
  writeFileSync(note, read(note).replace('work_id: notes', 'work_id: notes\nupdated: 2010-01-01\nverified_at: 2010-01-01'));
  const ledger = join(root, '.tactpin/state.json'), untouched = read(ledger);
  const weekly = run('weekly');
  assert.equal(read(ledger), untouched);
  const reasons = weekly.issues.map((i) => i.reason);
  for (const reason of ['symlink','possible-secret','work-mismatch','choose-work','broken-link','review-age','evidence-age',
    'duplicate-memo','possible-contradiction','missing-checks']) assert.ok(reasons.includes(reason), reason);
  assert.doesNotMatch(JSON.stringify(weekly), /never include this|not assigned|ghp_/);
  const unassigned = weekly.memos.find((m) => !m.work);
  const scoped = run('weekly', { work });
  assert.ok(scoped.issues.some((i) => i.reason === 'broken-link' && i.page === 'Inbox/missing.md'));
  assert.ok(scoped.memos.every((m) => m.work === work));
  apply('triage', { work: 'plans', memo: unassigned.memo, choice: 'held' });
  assert.equal(run('weekly', { work: 'plans' }).counts.held, 1);
  assert.throws(() => run('triage', { work, memo: unassigned.memo, choice: 'reviewed' }));
});

test('a migrated inbox joins the weekly report, remains local, and works offline after review', (t) => {
  const { run, base, apply } = fixture(t);
  const from = join(base, 'prior');
  mkdirSync(join(from, 'inbox'), { recursive: true });
  writeFileSync(join(from, 'inbox', 'entry.md'), 'Private history');
  writeFileSync(join(from, 'inbox', 'README.md'), 'How to use the folder');
  apply('import', { from, work, library: 'prior', format: 'structured' });
  rmSync(from, { recursive: true, force: true });
  const report = run('weekly');
  assert.equal(report.counts.total, 1);
  const { memo, imported } = report.memos[0];
  assert.equal(imported.library, 'prior');
  assert.throws(() => run('triage', { work, memo, choice: 'propose', topic: 'prior', text: 'Try this.' }), /adopt/);
  apply('triage', { work, memo, choice: 'archive' });
  assert.equal(run('weekly').counts.archived, 1);
  assert.equal(run('context', { work }).text, '');
});

test('unmodified imported reviews survive a new edition and changed files require a fresh review', (t) => {
  const { run, apply, base, root } = fixture(t);
  const from = join(base, 'source');
  mkdirSync(join(from, 'inbox'), { recursive: true });
  const entry = join(from, 'inbox', 'entry.md');
  writeFileSync(entry, 'Prior draft');
  const request = { from, work, library: 'old' };
  apply('import', { ...request, format: 'structured' });
  const before = run('weekly').memos[0];
  apply('triage', { work, memo: before.memo, choice: 'reviewed' });
  writeFileSync(join(from, 'inbox', 'another.md'), 'Second draft');
  apply('update', request);
  const later = run('weekly');
  assert.equal(later.counts.pending, 1);
  assert.equal(later.counts.reviewed, 1);
  assert.ok(!later.issues.some((i) => i.reason === 'missing-memo'));
  const prior = later.memos.find((m) => m.memo === before.memo);
  assert.notEqual(prior.page, before.page);
  assert.equal(prior.status, 'reviewed');
  assert.equal(read(join(root, prior.page)), read(join(root, before.page)));
  writeFileSync(entry, 'Updated draft');
  apply('update', request);
  const edited = run('weekly');
  assert.equal(edited.counts.pending, 2);
  assert.ok(edited.issues.some((i) => i.reason === 'edited-memo' && i.memo === before.memo));
  assert.equal(apply('triage', { work, memo: before.memo, choice: 'held' }).review.text, 'Updated draft');
});

test('English work IDs that are reserved importer folder names still have an inbox', (t) => {
  const { root, apply, run } = fixture(t);
  for (const id of ['tools', 'hooks', 'config', 'kit', 'templates']) {
    apply('work', { work: id, title: id });
    const { memo } = run('capture', { work: id, topic: '절차', text: '검토 후 결정합니다.' });
    assert.equal(run('weekly', { work: id }).memos[0].memo, memo);
    apply('triage', { work: id, memo, choice: 'held' });
  }
  assert.equal(run('weekly').counts.held, 5);
  mkdirSync(join(root, 'Inbox', 'tools', '.git'));
  const report = run('weekly');
  assert.equal(report.counts.held, 4);
  assert.ok(report.issues.some((i) => i.reason === 'nested-repository'));
});

test('installed MCP accepts private captures under the bound role, never owner review or cross-work capture', (t) => {
  const { run, runtime, auth, home } = fixture(t);
  const request = (id, name, args) => ({ jsonrpc: '2.0', id, method: 'tools/call',
    params: { name: 'tactpin_' + name, arguments: args } });
  const note = { work, text: 'Private detail', source: 'Test record' };
  const input = [
    { jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    request(1, 'capture', note), request(2, 'weekly', { work }), request(3, 'triage', { work }),
    request(4, 'capture', { ...note, work: 'plans' }), request(5, 'context', { work }),
  ].map((row) => JSON.stringify(row)).join('\n') + '\n';
  const output = execFileSync(process.execPath, [runtime, 'mcp', auth.by, auth.generation], {
    cwd: home, env: { HOME: home, PATH: process.env.PATH }, input, encoding: 'utf8',
  });
  assert.ok(!output.includes(note.text));
  const [, captured, weekly, triage, denied, context] = output.trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(JSON.parse(captured.result.content[0].text).memo, run('weekly').memos[0].memo);
  assert.equal(weekly.error.code, -32602);
  assert.equal(triage.error.code, -32602);
  assert.ok(denied.result.isError);
  assert.equal(JSON.parse(context.result.content[0].text).text, '');
  assert.equal(run('weekly').counts.total, 1);
});
