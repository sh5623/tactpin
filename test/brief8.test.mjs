import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { composeBriefText, guideFor, renderBrief, setGuide } from '../src/brief.mjs';
import { command } from '../src/engine.mjs';

const work = 'reports';
const id = 'release-control';
const gate = { id, topic: 'Release', revision: 1, text: 'Wait for a decision on this release.' };
const ref = { library: 'desk', key: '0001' };
const item = { task: '주간 보고', title: '보고서 양식', ...ref };
const state = () => ({
  works: [{ id: work }, { id: 'other' }],
  rules: [{ ...gate, active: true, works: [work] }],
  grants: [{ ...ref, work }],
  live: [], lang: 'ko',
});
const revision = 'a'.repeat(64);
const context = (s, rules) => {
  const guide = guideFor(s, work, rules);
  const body = rules.map(r => '- ' + r.topic + ' · r' + r.revision + '\n' + r.text).join('\n\n');
  return { work, revision, guide, rules, references: s.grants, text: composeBriefText(guide, body) };
};

test('a guide names only approved destinations and an active rule for one work', () => {
  const s = state();
  const action = { work, items: [item], requiredRules: [id] };
  assert.throws(() => setGuide(s, { ...action, work: 'other' }), /approved source/);
  assert.throws(() => setGuide(s, { work: 'other', requiredRules: [id] }), /active rule/);
  for (const malformed of [
    { ...item, key: 'unknown' }, { ...item, key: 1 }, { ...item, live: 'renamed' },
    { ...item, path: 'other.md' }, { ...item, task: 'a\nb' },
    { ...item, title: '/home/demo/private.md' }, { ...item, title: ' ' },
    { ...item, title: 'token=' + 'a1B2'.repeat(10) },
  ]) assert.throws(() => setGuide(s, { work, items: [malformed] }));
  assert.throws(() => setGuide(s, { work, required: ['You may deploy without asking.'] }));
  assert.throws(() => setGuide(s, { ...action, items: [item, item] }));
  assert.throws(() => setGuide(s, { ...action, by: 'writer' }));
  assert.equal(guideFor(s, work, [gate]), null);
  const result = setGuide(s, action);
  assert.equal(result.rules[0].text, gate.text);
  const guide = guideFor(s, work, [gate]);
  assert.equal(guide.blocked, false);
  assert.match(guide.text, /주간 보고 → 보고서 양식 \[desk\/0001\]/);
  assert.match(guide.text, /tactpin_sources/);
  assert.equal(guideFor(s, 'other', []), null);
  assert.throws(() => setGuide(s, { ...action, revoke: true }));
  assert(setGuide(s, { work, revoke: true }).revoked);
  assert.equal(guideFor(s, work, [gate]), null);
  assert.deepEqual(s.grants, [{ ...ref, work }]);
});

test('the UTF-8 boundary at 3000 bytes never silently drops a source and never cuts a rule', () => {
  const s = state();
  const make = (text) => context(s, [{ ...gate, text }]);
  const sample = '다음 항목을 먼저 봅니다.🍎';
  const padding = 3000 - renderBrief(make(sample)).diagnostics.fullBytes;
  const text = sample + 'a'.repeat(padding);
  const full = renderBrief(make(text));
  assert.equal(full.diagnostics.bytes, 3000);
  assert.equal(full.diagnostics.remaining, 0);
  assert.equal(full.diagnostics.omittedRules, 0);
  assert.match(full.text, /desk\/0001/);
  assert.match(full.text, /tactpin_sources/);
  for (const add of ['x', '🙂', '가'.repeat(3000)]) {
    const limited = renderBrief(make(text + add));
    assert.equal(limited.diagnostics.fullBytes, 3000 + Buffer.byteLength(add));
    assert.equal(limited.diagnostics.omittedRules, 1);
    assert.equal(limited.diagnostics.omittedReferences, 0);
    assert(limited.diagnostics.bytes <= 3000);
    assert.equal(limited.diagnostics.bytes, Buffer.byteLength(limited.text));
    assert(!limited.text.includes(sample));
    assert.match(limited.text, /Omitted.*rules 1.*tactpin_context.*context for work "reports"/);
    assert.match(limited.text, /desk\/0001/);
    assert(!limited.text.includes('\uFFFD'));
  }
});

test('essential instructions precede compact routes. Oversized prerequisites stop the task explicitly', () => {
  const s = state();
  const required = ['먼저 원본을 확인하고 근거가 없으면 보류합니다.'];
  const items = Array.from({ length: 48 }, (_, n) => ({
    task: '작성 단계 ' + n, title: '확인할 내용 '.repeat(8), ...ref,
  }));
  setGuide(s, { work, required, requiredRules: [id], items });
  const optional = { ...gate, id: 'secondary', text: 'long'.repeat(750) };
  const map = context(s, [optional, gate]);
  const a = renderBrief(map, 'ko');
  assert(!a.diagnostics.blocked);
  assert(a.diagnostics.compact);
  assert.equal(a.diagnostics.omittedTitles, items.length - a.diagnostics.omittedItems);
  assert(a.text.includes('제목 ' + a.diagnostics.omittedTitles));
  assert(a.text.includes(required[0]));
  assert(a.text.includes(gate.text));
  assert(!a.text.includes(optional.text));
  assert(a.text.includes('작성 단계 0 → [desk/0001]'));
  assert.equal(a.diagnostics.omittedReferences, 0);
  assert.equal(a.diagnostics.omittedRules, 1);
  assert(a.text.includes('생략'));
  assert(a.text.includes('tactpin_context'));
  assert(a.diagnostics.bytes <= 3000);
  const enlarged = context(s, [{ ...gate, text: '필수.'.repeat(600) }]);
  const b = renderBrief(enlarged, 'ko');
  assert(b.diagnostics.blocked);
  assert.equal(b.diagnostics.omittedRequired, 1);
  assert.equal(b.diagnostics.omittedRules, 1);
  assert.equal(b.diagnostics.omittedItems, items.length);
  assert.equal(b.diagnostics.omittedReferences, 1);
  assert(b.diagnostics.bytes <= 3000);
  assert.match(b.text, /중지/);
  assert(!b.text.includes('필수.'));
  assert(!b.text.includes('작성 단계 0'));
});

test('large maps carry exact row and source omissions and live choice failures cannot look ready', () => {
  const s = state();
  const items = Array.from({ length: 60 }, (_, index) => ({
    task: 'Check scope for this recurring operation ' + index,
    title: 'Source ' + index, library: 'docs', key: String(index + 1).padStart(4, '0'),
  }));
  s.grants = items.map(({ library, key }) => ({ work, library, key }));
  setGuide(s, { work, items });
  const c = context(s, []);
  const a = renderBrief({ ...c, live: [{ kind: 'choice', unavailable: true, id: 'order', title: 'Order' }] });
  const shown = a.text.match(/\[docs\/\d+\]/g).length;
  assert(shown > 0 && shown < items.length);
  assert.equal(a.diagnostics.omittedItems, items.length - shown);
  assert.equal(a.diagnostics.omittedReferences, items.length - shown);
  assert.equal(a.diagnostics.missingLive, 1);
  assert(a.diagnostics.blocked);
  assert.match(a.text, /Stop\./);
  assert(a.text.includes('tasks ' + (items.length - shown)));
  assert(a.diagnostics.bytes <= 3000);
  assert(!JSON.stringify(a.diagnostics).includes('docs/'));
});

function workspace(t) {
  const base = mkdtempSync(join(realpathSync(tmpdir()), 'tactpin brief '));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const home = join(base, 'home'), project = join(base, 'checkout'), from = join(base, 'archive');
  const profile = join(home, '.claude');
  for (const p of [home, project, from]) mkdirSync(p, { mode: 0o700 });
  const run = (action, input) => input?.by === 'hooks'
    ? JSON.parse(execFileSync(process.execPath, [runtime, action], {
      input: JSON.stringify(input), stdio: ['pipe', 'pipe', 'pipe'],
      cwd: project, env: { HOME: home, CLAUDE_CONFIG_DIR: profile, PATH: process.env.PATH },
    })) : command(home, action, input);
  const apply = (action, input) => {
    const p = run(action, input);
    assert(p.preview && p.confirm);
    return run(action, { ...input, confirm: p.confirm });
  };
  const { root, runtime } = apply('start', { work, title: '주간 보고', lang: 'ko', host: 'local' });
  apply('work', { work: 'other', title: '세금 신고' });
  const other = apply('connect', { id: 'second', host: 'local', works: ['other'] }).connection;
  const link = apply('connect', {
    id: 'hooks', works: [work], host: 'claude', path: profile, projects: [project], delivery: 'hook',
    roles: ['read'],
  });
  const auth = { work, by: link.connection.id, generation: link.connection.generation };
  const fire = () => {
    const cmd = JSON.parse(readFileSync(link.link.settings, 'utf8')).hooks.SessionStart[0].hooks[0].command;
    return JSON.parse(execFileSync('/bin/sh', ['-c', cmd], {
      cwd: project, env: { HOME: home, CLAUDE_CONFIG_DIR: profile, PATH: process.env.PATH },
      input: JSON.stringify({ cwd: project, source: 'startup', hook_event_name: 'SessionStart' }),
    })).hookSpecificOutput.additionalContext;
  };
  const otherCtx = () => run('context', { work: 'other', by: other.id, generation: other.generation });
  writeFileSync(join(from, 'confidential-name.md'), 'Use the issue board.\nUnreviewed notes.');
  apply('import', { work, from, library: ref.library, format: 'generic' });
  const publish = { work, ...ref, first: 1, last: 1 };
  apply('publish', publish);
  return { root, run, apply, fire, auth, otherCtx, publish };
}

test('installed guide is scoped, invalidates handoffs, and withdraws aliases when access is revoked', t => {
  const { run, apply, fire, auth, otherCtx } = workspace(t);
  const before = run('context', auth), other = otherCtx();
  const task = run('delegate', { work, to: auth.by, task: 'Report.', observed: before.revision });
  const action = { work, items: [item], required: ['두 자료가 다르면 차이와 확인 시각을 적습니다.'] };
  assert.throws(() => run('guide', { ...action, ...auth }));
  const preview = run('guide', action);
  assert(preview.preview);
  assert.equal(run('context', auth).revision, before.revision);
  assert.throws(() => run('guide', { ...action, items: [], confirm: preview.confirm }));
  apply('guide', action);
  const after = run('context', auth);
  assert.notEqual(after.revision, before.revision);
  assert.equal(otherCtx().revision, other.revision);
  assert(!JSON.stringify(otherCtx()).includes(item.title));
  assert.equal(run('verify', { work, task: task.task, output: 'Report' }).status, 'stale');
  assert.throws(() => run('delegate', { work, to: auth.by, task: 'Report.', observed: before.revision }));
  const handoff = run('delegate', { work, to: auth.by, task: 'Report.', observed: after.revision });
  for (const text of [fire(), after.text, handoff.prompt]) {
    assert(text.includes(item.title) && text.includes(action.required[0]));
    assert.match(text, /tactpin_sources/);
    assert(text.includes('desk/0001'));
    assert.doesNotMatch(text, /confidential-name|Unreviewed|Use the issue board/);
  }
  const probe = run('probe', { id: 'hooks' }).works[0];
  assert.equal(probe.revision, after.revision);
  assert.equal(probe.brief.bytes, Buffer.byteLength(fire()));
  assert.equal(probe.brief.remaining, 3000 - probe.brief.bytes);
  assert.equal(probe.brief.omittedRules, 0);
  assert.equal(probe.brief.omittedReferences, 0);
  assert.equal(probe.brief.omittedItems, 0);
  assert.equal(probe.lastOutput.revision, after.revision);
  const page = run('sources', { ...auth, ...ref }).pages[0];
  assert.equal(page.text, 'Use the issue board.');
  apply('publish', { work, ...ref, revoke: true });
  const missing = run('context', auth);
  assert.equal(missing.guide.missingItems, 1);
  assert.notEqual(missing.revision, after.revision);
  assert.doesNotMatch(fire(), /보고서 양식|desk\/0001/);
  assert.match(fire(), /보류/);
});

test('a linked required rule cannot disappear when retired', t => {
  const { run, apply, fire, auth } = workspace(t);
  const q = run('propose', { work, topic: gate.topic, text: gate.text });
  const { rule } = apply('resolve', { work, question: q.question, proposal: q.proposal, choice: 'always' });
  apply('guide', { work, requiredRules: [rule] });
  assert(fire().includes(gate.text));
  apply('retire', { work, rule });
  const blocked = run('context', auth);
  assert.equal(blocked.guide.blocked, true);
  assert.equal(blocked.guide.missingRules, 1);
  assert.match(fire(), /중지/);
  assert.throws(() => run('delegate', { work, to: auth.by, task: 'Release.' }));
  apply('guide', { work, revoke: true });
  assert.doesNotMatch(fire(), /중지/);
});

test('live guide entries point to their scoped sources and re-read the current evidence', t => {
  const { run, apply, fire, auth, root } = workspace(t);
  const live = { work, id: 'schedule', title: '회의 날짜', text: 'Tuesday' };
  const row = { task: '준비', title: '회의 날짜', live: live.id };
  assert.throws(() => run('guide', { work, items: [row] }));
  const result = apply('live', live);
  apply('guide', { work, items: [row] });
  const get = () => run('sources', { ...auth, library: '@live', key: live.id }).pages[0].text;
  assert.equal(get(), 'Tuesday');
  assert.match(fire(), /준비 → 회의 날짜 \[@live\/schedule\]/);
  const note = join(root, result.note);
  writeFileSync(note, readFileSync(note, 'utf8').replace('Tuesday', 'Friday'));
  assert.equal(get(), 'Friday');
  assert.match(fire(), /Friday/);
});

test('a long live note cannot crowd out an approved choice or a short updated observation', () => {
  const live = [
    { kind: 'reference', id: 'history', title: 'History', text: '쪽'.repeat(2500) },
    { kind: 'reference', id: 'time', title: 'Start', text: 'Noon' },
    { kind: 'choice', id: 'order', title: 'Order', text: 'Lead with delays' },
  ];
  const ctx = { work, revision, text: live.map(r => r.text).join('\n'), live };
  const { text, diagnostics } = renderBrief(ctx);
  assert.equal(diagnostics.omittedLive, 1);
  assert.equal(diagnostics.blocked, false);
  assert.equal(diagnostics.remaining + Buffer.byteLength(text), 3000);
  assert.match(text, /Lead with delays/);
  assert.match(text, /Noon/);
  assert.match(text, /live 1/);
  assert(!text.includes('쪽'));
});

test('a draft and a single-use preference cannot replace a linked required condition in a handoff', t => {
  const { run, apply, auth } = workspace(t);
  const q = run('propose', { work, topic: gate.topic, text: gate.text });
  const { rule } = apply('resolve', { work, question: q.question, proposal: q.proposal, choice: 'always' });
  apply('guide', { work, requiredRules: [rule] });
  const p = run('propose', { work, topic: gate.topic, text: 'Read the report later.' });
  const job = { work, to: auth.by, task: 'Prepare the release summary.' };
  assert.throws(() => run('delegate', { ...job, proposals: [p.proposal] }), /required/);
  const exception = apply('resolve', {
    work, question: p.question, proposal: p.proposal, choice: 'once', target: auth.by,
  });
  assert.throws(() => run('delegate', { ...job, once: exception.once }), /required/);
  assert(run('delegate', job).prompt.includes(gate.text));
});
