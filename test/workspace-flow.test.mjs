import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { paths, plan, planSpace } from '../src/install.mjs';
import { select } from '../src/projects.mjs';
import { workflow } from '../src/workflow.mjs';
import { wizard } from '../src/wizard.mjs';
import { trial } from '../src/trial.mjs';

function fixture(t) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'tactpin-folder-')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { HOME: home, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  const { brain } = paths(home);
  const opts = { home, env, id: 'desk', lang: 'ko', folder: join(home, 'My Vault', 'Work notes') };
  const project = join(home, 'shop');
  const init = (rule = 'Keep the subject short.') => {
    const setup = planSpace(opts, rule);
    return setup.apply(setup.preview.confirm);
  };
  const attach = (agent = 'claude') => {
    if (!existsSync(project)) execFileSync('git', ['init','--template=','-q',project], { env });
    const opt = { ...opts, project, agent, mode: 'agent-only' };
    return plan(opt);
  };
  const run = (command, args = {}, data) => workflow(command, { ...opts, ...(args.project ? {} : { space: opts.id }), ...args }, brain, data);
  const hook = () => select(brain, 'claude', { cwd: project, hook_event_name: 'SessionStart' }, join(home, '.claude/settings.json'))?.hookSpecificOutput.additionalContext;
  return { ...opts, brain, project, init, attach, run, hook };
}

const proposal = { kind: 'decision', topic: 'report', text: 'State impact before volume.', source: 'demo',
  checks: { before: [['Impact','Volume']], excludes: ['private-marker'] } };
const approve = (f, input = proposal) => {
  const { id: item } = f.run('inbox', {}, input);
  const { confirm, checks } = f.run('review', { item });
  assert.deepEqual(checks, input.checks);
  f.run('resolve', { item, choice: 'project', confirm });
  return item;
};

test('a lengthy draft stays intact while only reviewed lines reach a project and its other agent', t => {
  const f = fixture(t);
  const { notes } = f.init();
  const original = f.run('context');
  const draft = '첫째 줄\n' + '비공개 메모 '.repeat(900) + '\n셋째 줄\n다음 줄\n';
  writeFileSync(notes.area, draft);
  assert.equal(f.run('status').note.state, 'pending');
  assert.equal(f.run('context').text, original.text);
  assert.throws(() => f.run('review-map'), /3000.*--lines/);
  for (const lines of ['0','3,1','1-3,2','7','1-', '1,,3']) assert.throws(() => f.run('review-map', { lines }));
  const opts = { lines: '1,3-4' };
  const first = f.run('review-map', opts);
  assert(first.sourceBytes > 3000 && first.bytes < 3000);
  assert.equal(first.text, '첫째 줄\n셋째 줄\n다음 줄');
  writeFileSync(notes.area, draft + '후기');
  assert.throws(() => f.run('review-map', { ...opts, confirm: first.confirm }), /changed/);
  const approved = f.run('review-map', opts);
  f.run('review-map', { ...opts, confirm: approved.confirm });
  assert.equal(f.run('status').note.state, 'reviewed');
  const snapshot = f.run('context');
  assert.equal(Buffer.byteLength(snapshot.text), approved.bytes);
  assert(!snapshot.text.includes('비공개'));
  const link = f.attach();
  assert.equal(link.preview().attachingSpace, true);
  link.apply();
  assert.throws(() => f.run('context'), /standalone/);
  assert(f.hook().includes(approved.text));
  f.attach('codex').apply();
  const codex = f.run('context', { project: f.project, agent: 'codex' });
  assert(codex.text.includes(approved.text) && !codex.text.includes('비공개'));
  assert.equal(readFileSync(notes.area, 'utf8'), draft + '후기');
  writeFileSync(notes.area, 'A pending correction.');
  assert(f.hook().includes(approved.text));
  assert(!f.hook().includes('pending correction'));
});

test('approved checks apply to fresh briefs and cannot be bypassed by adding an easier check', t => {
  const f = fixture(t);
  const { notes } = f.init();
  const item = approve(f);
  const request = { task: 'Draft notes.' };
  const first = f.run('delegate', {}, { ...request, checks: { includes: ['ok'] } });
  assert(!first.prompt.includes('private-marker'));
  const failed = f.run('verify', { task: first.id }, 'ok Volume then Impact');
  assert.deepEqual(failed.failures, ['before[0]']);
  const next = f.run('delegate', {}, request);
  assert(f.run('verify', { task: next.id }, 'Impact then Volume').ok);
  const page = readFileSync(notes.review, 'utf8');
  assert(page.includes('항목 순서') && !page.includes('private-marker'));
  const { confirm } = f.run('review', { item });
  f.run('resolve', { item, choice: 'retire', confirm });
  assert.throws(() => f.run('delegate', {}, request), /checks/);
  assert(readFileSync(notes.review, 'utf8').includes('철회'));
});

test('an edited check alone invalidates an older task and a one-time override is consumed once', t => {
  const f = fixture(t);
  f.init();
  approve(f);
  const task = { task: 'Short report' };
  const first = f.run('delegate', {}, task);
  approve(f, { ...proposal, checks: { includes: ['Impact'] } });
  assert.deepEqual(f.run('verify', { task: first.id }, 'Impact Volume').failures, ['stale']);
  const { id: item } = f.run('inbox', {}, { ...proposal, text: 'Only volume today.', checks: { includes: ['Volume'] } });
  f.run('resolve', { item, choice: 'once' });
  const one = f.run('delegate', {}, { ...task, once: item });
  assert(f.run('verify', { task: one.id }, 'Volume').ok);
  assert.throws(() => f.run('delegate', {}, { ...task, once: item }));
  assert(!f.run('verify', { task: f.run('delegate', {}, task).id }, 'Volume').ok);
});

test('previews reject a switched folder, a changed draft and lost folder ownership', t => {
  const f = fixture(t);
  const a = planSpace(f);
  const b = planSpace({ ...f, folder: join(f.home, 'Another') });
  assert.throws(() => b.apply(a.preview.confirm));
  assert(!existsSync(f.brain));
  const { notes } = f.init();
  const p = f.attach();
  p.preview();
  writeFileSync(notes.area, 'Owner edit');
  assert.throws(() => p.apply(), /changed/);
  rmSync(f.folder, { recursive: true });
  assert.throws(() => planSpace(f), /unavailable/i);
  assert(!existsSync(f.folder));
});

test('first-run wizard can try a single correction, cancel safely or initialize without Git', async t => {
  const f = fixture(t);
  const run = async answers => {
    const lines = [];
    const result = await wizard({ ...f, project: undefined }, async () => answers.shift(), line => lines.push(line));
    assert.equal(answers.length, 0);
    return { result, lines };
  };
  assert((await run(['1','2',''])).result.trial);
  assert((await run(['2','Use a short title.',''])).result.cancelled);
  assert(!existsSync(f.folder) && !existsSync(f.brain));
  const { result } = await run(['2','Use a short title.','APPLY']);
  assert(result.applied && existsSync(result.notes.start));
  assert(!existsSync(f.project));
  assert(f.run('context').text.includes('short title'));
});

test('try makes scope and missed checks observable in disposable homes', () => {
  const always = trial(), single = trial({ scope: 'once' }), reject = trial({ scope: 'reject' });
  assert(always.next.ok && always.following.received && !always.missed.ok);
  assert(single.next.received && !single.following.received);
  assert(!reject.next.received && !reject.following.received);
});
