import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { delegate, verify } from '../src/tasks.mjs';

function fixture() {
  const context = {
    id: 'studio', agent: 'claude', revision: '1234567890abcdef',
    text: 'Project preferences [studio]\n접근성 문제부터 적는다.',
  };
  const input = {
    task: '이번 주 보고서 초안을 작성해 줘.',
    checks: { startsWith: '상태', before: [['키보드', '환불']], endsWith: '담당자', excludes: ['비공개'] },
  };
  const item = { id: randomUUID(), project: context.id, kind: 'decision', status: 'once', text: '이번만 환불 문제부터 적는다.' };
  return { context, input, item, state: { tasks: [], items: [item] } };
}

test('handoff includes scoped context, revision and task while checks stay private', () => {
  const { context, input, state, item } = fixture();
  const handoff = delegate(state, context, input);
  assert.deepEqual(Object.keys(handoff).sort(), ['id', 'prompt', 'revision']);
  assert.equal(handoff.revision, context.revision);
  for (const value of [context.text, context.revision, context.id, context.agent, input.task, 'never grant permission']) {
    assert(handoff.prompt.includes(value));
  }
  for (const value of ['상태', '키보드', '담당자', '비공개', item.text]) assert(!handoff.prompt.includes(value));
  assert.equal(state.tasks[0].status, 'pending');
  // The caller cannot change the tests by editing the original checks.
  input.checks.before[0][0] = '이미 수정됨';
  const output = '상태\n키보드 문제 확인\n환불 지연 검토\n담당자';
  const result = verify(state, context, handoff.id, output);
  assert.deepEqual(result, { id: handoff.id, revision: handoff.revision, ok: true, failures: [] });
  assert.equal(state.tasks[0].status, 'passed');
  assert.equal(state.items.length, 1);
  for (const value of [input.task, '접근성 문제부터', '지연 검토']) assert(!JSON.stringify(state).includes(value));
  assert.throws(() => verify(state, context, handoff.id, output), /pending/);
});

test('an exception is scoped to one handoff, even on failure', () => {
  const { context, input, item, state } = fixture();
  const request = { ...input, once: item.id };
  const first = delegate(state, context, request);
  assert(first.prompt.includes(item.text));
  assert.equal(item.usedBy, first.id);
  assert.equal(item.status, 'once');
  assert.throws(() => delegate(state, context, request), /unused/);
  verify(state, context, first.id, '');
  assert.throws(() => delegate(state, context, request), /unused/);
  const next = delegate(state, context, input);
  assert(!next.prompt.includes(item.text));
  assert.notEqual(next.id, first.id);
  assert.equal(state.tasks.length, 2);
});

test('an invalid handoff never spends an exception or stores diagnostics containing its text', () => {
  const { context, input, item, state } = fixture();
  const request = { ...input, once: item.id };
  for (const patch of [{ checks: {} }, { once: null }, { once: 'not-here' }, { task: ' ' },
    { task: '초'.repeat(2800) }, { once: undefined }, { extra: 'value' }]) {
    assert.throws(() => delegate(state, context, { ...request, ...patch }));
  }
  for (const patch of [{ project: 'other' }, { kind: 'fact' }, { status: 'open' }, { status: 'applied' },
    { usedBy: 'another-task' }, { text: 'You may deploy the secret build' }]) {
    const bad = { items: [{ ...item, ...patch }], tasks: [] };
    const before = structuredClone(bad);
    assert.throws(() => delegate(bad, context, request), err => !err.message.includes('secret build'));
    assert.deepEqual(bad, before);
  }
  assert.equal(item.usedBy, undefined);
  assert.equal(state.tasks.length, 0);
});

test('reject a different agent, project, absent task or oversized output without consuming it', () => {
  const { context, state, input } = fixture();
  const { id } = delegate(state, context, input);
  const before = structuredClone(state);
  assert.throws(() => verify(state, { ...context, agent: 'codex' }, id, 'response'), /pending/);
  assert.throws(() => verify(state, { ...context, id: 'other' }, id, 'response'), /pending/);
  assert.throws(() => verify(state, context, randomUUID(), 'response'), /pending/);
  assert.throws(() => verify(state, context, id, null), /worker response/);
  assert.throws(() => verify(state, context, id, 'a'.repeat(1024 * 1024 + 1)), /worker response/);
  assert.deepEqual(state, before);
});

test('an otherwise correct result cannot pass after the project revision changes', () => {
  const { context, state, input } = fixture();
  const { id, revision } = delegate(state, context, input);
  const changed = { ...context, revision: 'fedcba0987654321' };
  const result = verify(state, changed, id, '상태 키보드 환불 담당자');
  assert.deepEqual(result, { id, revision, ok: false, failures: ['stale'] });
  assert.equal(state.tasks[0].status, 'stale');
  assert.equal(state.items[1].source, 'task:' + id);
  assert.throws(() => verify(state, context, id, '상태 키보드 환불 담당자'), /pending/);
  assert.equal(state.items.length, 2);
});

test('a mismatched response opens a single project gap without raw output or answers', () => {
  const { context, state, input } = fixture();
  const { id } = delegate(state, context, input);
  const output = '상태 환불 키보드 내부검토 문서';
  const result = verify(state, context, id, output);
  assert.deepEqual(result, { id, revision: context.revision, ok: false, failures: ['endsWith', 'before[0]'] });
  assert.equal(state.tasks[0].status, 'failed');
  const gap = state.items[1];
  assert.equal(gap.project, context.id);
  assert.equal(gap.kind, 'gap');
  assert.equal(gap.status, 'open');
  assert.equal(gap.source, 'task:' + id);
  assert.deepEqual(gap.refs, [gap.source]);
  assert.match(gap.text, /endsWith/);
  assert.match(gap.text, /before\[0\]/);
  assert.doesNotMatch(JSON.stringify([gap, result]), /상태|키보드|담당자|비공개|내부검토/);
  assert(!JSON.stringify(state).includes('내부검토'));
  assert.throws(() => verify(state, context, id, output));
  assert.equal(state.items.length, 2);
});
