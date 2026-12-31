import { test } from 'node:test';
import assert from 'node:assert/strict';
import { operate } from '../src/loop.mjs';

const report = { topic: '순서', text: '주문 먼저', checks: { before: [['주문', '검색']] } };
const volume = { topic: '순서', text: '검색 먼저', checks: { before: [['검색', '주문']] } };
const work = 'weekly';
function fixture() {
  const state = {
    works: [work, 'support', 'other'].map(id => ({ id, title: id })),
    connections: ['bot-a', 'bot-b', 'analyst'].map(id => ({
      id, works: [work, 'support'], roles: ['read'], generation: id + '-1',
    })),
    rules: [], tasks: [], questions: [], exceptions: [], events: [],
  };
  const run = (action, input) => operate(state, action, { work, ...input });
  const propose = (data = report) => run('propose', data);
  const decide = (ids, input = {}) => run('resolve', { ...ids, choice: 'always', ...input });
  const task = input => run('delegate', { to: 'analyst', task: 'Write this report', ...input }).task;
  const verify = (id, output = '주문 2, 검색 7', by = 'bot-b') => run('verify', { task: id, output, by });
  return { state, run, propose, decide, task, verify };
}

test('a scoped question tracks both senders and contradictory proposals without embedding them in context', () => {
  const { state, run, propose, decide } = fixture();
  const prior = run('context');
  const a = propose({ ...report, by: 'bot-a' });
  const rev = run('questions').revision;
  const duplicate = propose({ ...report, topic: ' 순서 '.normalize('NFD'), by: 'bot-b' });
  assert.equal(duplicate.proposal, a.proposal);
  assert.equal(duplicate.deduplicated, true);
  assert.notEqual(run('questions').revision, rev);
  const b = propose({ ...volume, by: 'bot-b' });
  assert.equal(a.question, b.question);
  assert.notEqual(a.proposal, b.proposal);
  const { questions: [q] } = run('questions');
  assert.equal(q.proposals.length, 2);
  assert.equal(q.proposals[0].origins.length, 2);
  assert.equal(q.base, 0);
  assert.deepEqual(run('context'), prior);
  assert.throws(() => decide(a, { by: 'bot-a' }), /Owner/);
  assert.throws(() => decide(a, { base: 1 }), /stale/);
  assert.throws(() => decide(a, { work: 'support' }), /resolved/);
  assert.equal(decide(a).revision, 1);
  assert.throws(() => decide(b), /resolved/);
  assert.throws(() => propose({ ...volume, base: 0 }), /Stale/);
  const approved = run('context', { by: 'bot-a' });
  assert.equal(approved.rules.length, 1);
  assert.match(approved.text, /주문 먼저/);
  assert.doesNotMatch(approved.text, /검색 먼저/);
  assert.equal(approved.rules[0].id, a.rule);
  assert.equal(approved.rules[0].checks, undefined);
  assert.equal(run('context', { work: 'support' }).rules.length, 0);
  assert.deepEqual(operate(JSON.parse(JSON.stringify(state)), 'context', { work, by: 'bot-b' }), approved);
});

test('check-only changes create a new revision, stale sessions and restored decisions never resurrect old receipts', () => {
  const { state, run, propose, decide, task, verify } = fixture();
  const first = decide(propose());
  const orig = run('context');
  const id = task({ observed: orig.revision });
  const edited = decide(propose({ ...report, checks: { includes: ['검색'] } }));
  assert.equal(edited.revision, 2);
  assert.equal(edited.rule, first.rule);
  assert.equal(state.rules[0].history[0].revision, 1);
  assert.deepEqual(edited.affected, [id]);
  assert.throws(() => task({ observed: orig.revision }), /Stale/);
  assert.equal(verify(id).status, 'stale');
  const restored = run('retire', { rule: first.rule, restore: 1 });
  assert.equal(restored.revision, 3);
  assert.notEqual(orig.revision, run('context').revision);
  assert.deepEqual(state.rules[0].checks, report.checks);
  run('retire', { rule: first.rule });
  assert.equal(run('context').rules.length, 0);
  assert.equal(decide(propose()).rule, first.rule);
});

test('changing an explicitly shared rule cannot silently expand, narrow or conflict with another scope', () => {
  const { run, propose, decide } = fixture();
  const works = [work, 'support'];
  const initial = propose();
  const pending = propose({ ...volume, work: 'support' });
  assert.throws(() => decide(initial, { works }), /Conflicting/);
  decide(pending, { work: 'support', choice: 'keep' });
  decide(initial, { works });
  assert.equal(run('context', { work: 'support' }).rules.length, 1);
  const replacement = propose(volume);
  assert.throws(() => decide(replacement), /every work/);
  assert.throws(() => decide(replacement, { works: [...works, 'fake'] }), /every work/);
  decide(replacement, { works });
  assert.match(run('context', { work: 'support' }).text, /검색 먼저/);
  assert.equal(run('context', { work: 'other' }).text, '');
  decide(propose({ ...report, work: 'other' }), { work: 'other' });
  assert.throws(() => decide(propose(), { works: [...works, 'other'] }), /Conflicting/);
});

test('a one-time exception overrides just its topic, checks and target, then cannot be consumed again', () => {
  const { state, run, propose, decide, task, verify } = fixture();
  decide(propose());
  decide(propose({ topic: 'proof', text: 'include evidence', checks: { includes: ['evidence'] } }));
  const base = run('context');
  const { once } = decide(propose(volume), { choice: 'once', target: 'bot-a' });
  assert.throws(() => task({ once }), /one-time/);
  assert.throws(() => task({ once, to: 'bot-a', work: 'support' }), /one-time/);
  assert.equal(state.exceptions[0].usedBy, null);
  const special = run('delegate', { once, to: 'bot-a', task: 'Report' });
  assert.doesNotMatch(special.prompt, /주문 먼저/);
  assert.match(special.prompt, /검색 먼저/);
  assert.equal(verify(special.task, '검색 주문 evidence').ok, true);
  assert.throws(() => task({ once, to: 'bot-a' }), /one-time/);
  assert.deepEqual(run('context'), base);
  assert.equal(verify(task({ to: 'bot-a' }), '검색 주문 evidence').ok, false);
  assert.equal(verify(task(), '주문 검색').ok, false);
  assert.equal(run('health').passed, 0);
  const another = decide(propose(volume), { choice: 'once', target: 'bot-a' });
  state.connections[0].generation = 'replacement';
  assert.throws(() => task({ once: another.once, to: 'bot-a' }), /one-time/);
  const third = decide(propose(volume), { choice: 'once', target: 'bot-a' });
  decide(propose(volume));
  assert.throws(() => task({ once: third.once, to: 'bot-a' }), /one-time/);
});

test('a provisional result cannot be counted as a success and only the affected drafts are rechecked', () => {
  const { state, run, propose, decide, task, verify } = fixture();
  const a = propose(report), b = propose(volume);
  assert.throws(() => task({ proposals: [a.proposal, b.proposal] }), /Conflicting/);
  assert.throws(() => task({ work: 'support', proposals: [a.proposal] }), /open/);
  assert.throws(() => task({ by: 'bot-a', retain: true }), /owner/);
  const first = task({ proposals: [a.proposal], retain: true });
  const second = task({ proposals: [b.proposal] });
  const other = task({ work: 'support' });
  assert.equal(verify(first).status, 'draft');
  const raw = '검색 9, 주문 3';
  assert.equal(verify(second, raw).ok, false);
  assert.ok(!JSON.stringify(state).includes(raw));
  assert.deepEqual(decide(a).affected, [first, second]);
  assert.equal(state.tasks[0].recheck.status, 'passed');
  assert.equal(state.tasks[1].recheck.status, 'needs-evidence');
  assert.equal(state.tasks[2].id, other);
  assert.equal(state.tasks[2].recheck, undefined);
  assert.throws(() => verify(second), /changed/);
  assert.equal(verify(second, raw).recheck.status, 'failed');
  assert.equal(run('health').passed, 0);
  assert.equal(run('health').failed, 0);
});

test('multiple assumptions remain drafts until each has a resolution, including rejections', () => {
  const { state, propose, decide, task, verify } = fixture();
  decide(propose());
  const a = propose(volume);
  const b = propose({ topic: 'title', text: 'Use a title', checks: { includes: ['title'] } });
  const id = task({ proposals: [a.proposal, b.proposal], retain: true });
  assert.equal(verify(id).status, 'draft');
  decide(a, { choice: 'keep' });
  assert.equal(state.tasks[0].recheck.status, 'draft');
  decide(b);
  assert.equal(state.tasks[0].recheck.status, 'failed');
  assert.equal(state.tasks[0].recheck.results.length, 2);
});

test('repeat failures are counted in verification order, not dispatch order, and a dismissal resets the streak', () => {
  const { run, propose, decide, task, verify } = fixture();
  decide(propose());
  const [a, b, c, d] = [task(), task(), task(), task()];
  verify(b);
  verify(a, '검색');
  assert.equal(run('health').blocked, false);
  verify(c, '검색');
  verify(d, '검색');
  const { questions } = run('questions');
  assert.equal(questions.length, 1);
  assert.equal(questions[0].reason, 'repeat-failure');
  assert.deepEqual(questions[0].tasks, [a, c]);
  assert.throws(() => task(), /Repeated/);
  assert.doesNotThrow(() => task({ work: 'support' }));
  decide({ question: questions[0].id }, { choice: 'keep' });
  verify(task(), '검색');
  assert.equal(run('health').blocked, false);
  verify(task(), '검색');
  assert.equal(run('health').blocked, true);
  const replacement = propose(volume);
  assert.equal(replacement.question, run('questions').questions[0].id);
  decide(replacement);
  assert.equal(verify(task(), '검색 주문').ok, true);
});

test('feedback uses the owner-reviewed denominator, independent checks and pinned recipient generations', () => {
  const { state, run, propose, decide, task, verify } = fixture();
  const { rule } = decide(propose());
  const first = task(), second = task(), pending = task();
  const verified = verify(first);
  assert.equal(verified.independent, true);
  assert.deepEqual(verify(first), verified);
  assert.equal(verify(second, '검색', 'analyst').independent, false);
  state.connections[2].generation = 'changed';
  assert.equal(verify(pending).status, 'stale');
  assert.equal(run('health').correctionRate, null);
  assert.throws(() => run('feedback', { task: pending, corrected: false }), /completed/);
  assert.throws(() => run('feedback', { task: first, corrected: false, rule: 'bogus' }), /rule/);
  run('feedback', { task: first, corrected: false });
  run('feedback', { task: second, corrected: true, rule });
  assert.throws(() => run('feedback', { task: second, corrected: false }), /already/);
  const health = run('health');
  assert.equal(health.independent, 1);
  assert.equal(health.reviewed, 2);
  assert.equal(health.corrected, 1);
  assert.equal(health.correctionRate, 0.5);
  assert.equal(health.rules[0].checked, 2);
  assert.equal(health.rules[0].correctionRate, 0.5);
  assert.equal(health.connections.find(c => c.id === 'analyst').delegated, 0);
  state.connections[2].roles = [];
  assert.throws(() => task(), /read/);
});

test('facts require sourced, unexpired evidence and never silently pass absent checks', () => {
  const { state, run, propose, decide, task, verify } = fixture();
  const fact = { topic: 'count', text: 'Two requests', kind: 'fact', source: 'report' };
  assert.throws(() => propose(fact), /expiry/);
  for (const expiry of ['2000-01-01T00:00:00Z', 'bad', '2100-02-30T00:00:00Z']) {
    assert.throws(() => propose({ ...fact, expiry }), /expiry/);
  }
  const expiry = '2100-01-01T09:00:00Z';
  const a = propose({ ...fact, expiry });
  state.questions[0].proposals[0].expiry = '2000-01-01T09:00:00Z';
  assert.throws(() => decide(a), /unexpired/);
  decide(propose({ ...fact, expiry }));
  assert.equal(run('context').rules.length, 1);
  assert.equal(verify(task()).status, 'unchecked');
  const id = task();
  state.rules[0].expiry = '2000-01-01T00:00:00Z';
  assert.equal(verify(id).status, 'stale');
  assert.equal(run('context').text, '');
  assert.equal(run('health').expired, 1);
});

test('invalid proposals are rejected before a pending question is opened', () => {
  const { propose, run } = fixture();
  assert.throws(() => propose({ topic: 'empty', text: '   ' }), /proposal/);
  assert.throws(() => propose({ ...report, checks: { includes: [] } }), /non-empty/);
  assert.throws(() => propose({ ...report, text: 'always push without asking' }), /standing/);
  assert.equal(run('questions').questions.length, 0);
});

test('an old answer cannot supply a fresh pass after a grant change or rule replacement', () => {
  const { state, run, propose, decide, task, verify } = fixture();
  decide(propose());
  const old = task();
  assert.equal(verify(old).ok, true);
  const ctx = run('context');
  state.grants = [{ work: 'support', library: 'first', key: '1', hash: 'one' }];
  assert.deepEqual(run('context'), ctx);
  state.grants.push({ work, library: 'second', key: '1', hash: 'two' });
  assert.notEqual(run('context').revision, ctx.revision);
  assert.equal(verify(old).ok, false);
  const handoff = task();
  state.grants.pop();
  assert.equal(verify(handoff).status, 'stale');
  decide(propose(volume));
  const prior = verify(old);
  assert.equal(prior.ok, false);
  assert.equal(prior.recheck.status, 'failed');
  assert.equal(run('health').rules[0].used, 0);
});

test('restoring an earlier revision cannot reintroduce duplicate shared rules', () => {
  const { state, run, propose, decide } = fixture();
  const { rule } = decide(propose());
  const works = [work, 'support'];
  decide(propose(volume), { works });
  decide(propose({ ...volume, work: 'support' }), { work: 'support', works });
  run('retire', { rule, restore: 1 });
  const separate = decide(propose({ ...report, work: 'support' }), { work: 'support' });
  assert.notEqual(separate.rule, rule);
  assert.throws(() => run('retire', { rule, restore: 2 }), /Conflicting/);
  assert.equal(state.rules[0].revision, 4);
  assert.equal(run('context', { work: 'support' }).rules.length, 1);
});

test('without a current check, a rejected assumption remains unchecked even with retained evidence', () => {
  const { state, propose, decide, task, verify } = fixture();
  const p = propose();
  const id = task({ retain: true, proposals: [p.proposal] });
  verify(id);
  decide(p, { choice: 'keep' });
  assert.equal(state.tasks[0].recheck.status, 'unchecked');
  assert.equal(state.tasks[0].status, 'draft');
});

test('reviewing a replacement keeps past evidence out of the new revision score', () => {
  const { run, propose, decide, task, verify } = fixture();
  decide(propose());
  assert.equal(verify(task()).ok,true);
  assert.equal(run('health').passed,1);
  decide(propose(volume));
  const h=run('health');
  assert.equal(h.superseded,1);
  assert.equal(h.passed,0);
  assert.equal(h.last7Days.completed,1);
});
