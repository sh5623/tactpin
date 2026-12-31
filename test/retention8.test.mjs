import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { command } from '../src/engine.mjs';

const library = { work: 'desk', library: 'manual' };
const doc = { ...library, key: '0001' };
const task = { work: 'packing' };
const other = { work: 'returns' };
const original = [
  '# Packing guide', 'Wrap the glass.', 'Use a small box.', 'Keep labels dry.',
  'Private draft.', 'Save the receipt.', 'Compare the order number.',
];
const shifted = [
  '# New heading', 'Private revision.', original[1], original[2], original[3],
  'Inserted private sentence.', 'Another draft.', original[5], original[6],
];

function device(home) {
  mkdirSync(home, { mode: 0o700 });
  const run = (action, input = {}) => command(home, action, input);
  const apply = (action, input) => {
    const preview = run(action, input);
    assert.ok(preview.preview && preview.confirm);
    return run(action, { ...input, confirm: preview.confirm });
  };
  const connect = () => {
    const { id, generation } = apply('connect', {
      id: 'reader', host: 'local', works: [task.work, other.work], roles: ['read'],
    }).connection;
    const actor = { by: id, generation };
    return {
      context: (target = task) => run('context', { ...actor, ...target }),
      page: (target = task) => run('sources', { ...actor, ...doc, ...target }).pages[0],
    };
  };
  return { run, apply, connect };
}

function fixture(t) {
  const base = mkdtempSync(join(realpathSync(tmpdir()), 'retention-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const from = join(base, 'original');
  const { run, apply, connect } = device(join(base, 'home'));
  const { root } = apply('start', { work: library.work, title: 'Desk' });
  const write = lines => writeFileSync(join(from, 'manual.md'), lines.join('\n') + '\n');
  mkdirSync(from);
  write(original);
  apply('import', { ...library, from, format: 'structured' });
  const record = () => run('coverage', library).records[0];
  const entry = (changes = {}) => ({
    path: 'manual.md', hash: record().hash, target: task.work, related: [other.work],
    mode: 'procedure', reason: 'Reviewed for warehouse staff.', ...changes,
  });
  apply('organize', {
    ...library, works: [{ id: task.work, title: 'Packing' }, { id: other.work, title: 'Returns' }],
    entries: [entry()],
  });
  const update = (lines = shifted) => {
    write(lines);
    return apply('update', { ...library, from });
  };
  const publish = (first, last = first, target = task) =>
    apply('publish', { ...doc, first, last, target: target.work });
  function decide(first, topic = 'Labels', shared = false) {
    const { question, proposal } = run('adopt', { ...doc, first, last: first, topic });
    return apply('resolve', {
      ...task, question, proposal, choice: 'always', ...(shared && { works: [task.work, other.work] }),
    });
  }
  const review = changes => ({ ...library, partial: true, entries: [entry(changes)] });
  const restore = () => {
    const copy = join(base, 'copy');
    cpSync(root, copy, { recursive: true });
    rmSync(from, { recursive: true });
    const peer = device(join(base, 'other'));
    peer.apply('restore', { root: copy });
    return { ...peer, ...peer.connect() };
  };
  return { ...connect(), run, apply, record, publish, decide, review, update, restore };
}

test('a moved exact selection stays effective through two editions and an offline restore', t => {
  const f = fixture(t);
  f.publish(2, 3);
  f.publish(6);
  const rule = f.decide(4);
  f.apply('guide', {
    ...task, items: [{ task: 'Packing', title: 'Checklist', library: doc.library, key: doc.key }],
    requiredRules: [rule.rule],
  });
  const start = f.context();
  const expected = f.page();
  assert.deepEqual(expected.passages, ['Wrap the glass.\nUse a small box.', 'Save the receipt.']);
  const issued = f.run('delegate', {
    ...task, to: 'reader', task: 'Pack the order.', observed: start.revision,
    checks: { includes: ['dry'] },
  });
  const update = f.update();
  assert.equal(update.suspended.grants.length + update.suspended.rules.length, 0);
  assert.deepEqual(update.preserved[0].grants[0].ranges, [{ first: 3, last: 4 }, { first: 8, last: 8 }]);
  assert.equal(update.preserved[0].rules[0].first, 5);
  assert.equal(f.record().pendingReview, true);
  assert.equal(f.record().mode, 'candidate');
  assert.equal(f.context().revision, start.revision);
  assert.deepEqual(f.page(), expected);
  for (const line of [3, 6, 7]) {
    const range = { ...doc, first: line, last: line };
    assert.throws(() => f.run('adopt', { ...range, topic: 'Changed' }), /review/i);
    assert.throws(() => f.run('publish', { ...range, replace: true }), /review/i);
  }
  assert.throws(() => f.run('publish', { ...doc, first: 8, last: 8, target: other.work }));
  assert.equal(f.context(other).references.length, 0);
  const next = f.update(['Private introduction.', ...shifted]);
  assert.equal(next.preserved[0].rules[0].first, 6);
  assert.deepEqual(f.page(), expected);
  assert.equal(f.context().revision, start.revision);
  assert.equal(f.run('verify', { ...task, task: issued.task, output: 'Labels are dry.' }).status, 'passed');
  const copy = f.restore();
  assert.equal(copy.context().revision, start.revision);
  assert.deepEqual(copy.page(), expected);
  assert.equal(copy.run('coverage', library).pendingReview, 1);
  assert.throws(() => copy.run('publish', { ...doc, first: 7, last: 7 }));
});

test('retained references and multi-work decisions must remain valid under reclassification', t => {
  const f = fixture(t);
  f.publish(2, 3);
  f.decide(4, 'Labels', true);
  f.update();
  const before = f.context();
  for (const invalid of [
    { mode: 'private' },
    { related: [] },
    { holds: [{ first: 3, last: 4, note: 'Pause this reference.' }] },
    { holds: [{ first: 5, last: 5, note: 'Pause this decision.' }] },
  ]) {
    assert.throws(() => f.run('organize', f.review(invalid)));
    assert.equal(f.record().pendingReview, true);
    assert.equal(f.context().revision, before.revision);
  }
  // Reversing primary and related work keeps both existing scopes valid.
  f.apply('organize', f.review({
    target: other.work, related: [task.work],
    holds: [{ first: 6, last: 7, note: 'Do not share drafts.' }],
  }));
  assert.equal(f.record().target, other.work);
  assert.equal(f.page().text, original.slice(1, 3).join('\n'));
  assert.equal(f.context(other).references.length, 0);
  assert.equal(f.record().pendingReview, false);
  assert.equal(f.record().carried, null);
  assert.equal(f.context().revision, before.revision);
  assert.equal(f.context(other).rules[0].text, original[3]);
  assert.throws(() => f.run('publish', { ...doc, first: 6, last: 6 }));
});

test('revoking one moved range preserves only the other, and full revocation survives a later edit', t => {
  const f = fixture(t);
  f.publish(2, 3);
  f.publish(6);
  f.update();
  const before = f.context().revision;
  const revoke = { ...doc, revoke: true };
  assert.throws(() => f.run('publish', { ...revoke, first: 2, last: 3 }));
  f.apply('publish', { ...revoke, first: 3, last: 4 });
  assert.notEqual(f.context().revision, before);
  assert.equal(f.page().text, original[5]);
  assert.deepEqual(f.record().carried.grants[0].ranges, [{ first: 8, last: 8 }]);
  f.update(['Changed introduction.', ...shifted]);
  assert.equal(f.page().text, original[5]);
  f.apply('publish', { ...revoke, first: 9, last: 9 });
  assert.equal(f.record().carried, null);
  assert.equal(f.context().references.length, 0);
  assert.throws(() => f.page());
  const change = f.update(['Edited introduction.', ...shifted]);
  assert.equal(change.preserved.length, 0);
  assert.equal(f.restore().context().references.length, 0);
});

test('a changed range suspends its combined grant, leaving a separate recipient and unchanged rule intact', t => {
  const f = fixture(t);
  f.publish(2, 3);
  f.publish(6);
  f.publish(6, 6, other);
  const outdated = f.decide(4);
  f.decide(7, 'Review', true);
  const a = f.context(), b = f.context(other);
  const after = [...shifted];
  after[2] = 'Use different wrapping.';
  after[4] = 'Never cover printed labels.';
  const result = f.update(after);
  assert.deepEqual(result.suspended.grants.map(g => g.work), [task.work]);
  assert.deepEqual(result.suspended.rules.map(r => r.id), [outdated.rule]);
  assert.equal(f.context().references.length, 0);
  assert.notEqual(f.context().revision, a.revision);
  assert.deepEqual(f.context().rules.map(r => r.text), [original[6]]);
  assert.equal(f.context(other).revision, b.revision);
  assert.equal(f.page(other).text, original[5]);
  assert.throws(() => f.run('adopt', { ...doc, first: 5, last: 5, topic: 'Labels' }));
});

test('a duplicate of selected text cannot move a grant or decision by guessing the intended line', t => {
  const f = fixture(t);
  f.publish(6);
  f.decide(4);
  const change = f.update([...shifted, original[3], original[5]]);
  assert.equal(change.preserved.length, 0);
  assert.equal(change.suspended.rules.length, 1);
  assert.equal(change.suspended.grants.length, 1);
  assert.equal(f.context().rules.length + f.context().references.length, 0);
});

test('reclassifying a retained rule as private prevents restoring that revision after a replacement', t => {
  const f = fixture(t);
  const first = f.decide(4);
  f.update();
  const q = f.run('propose', { ...task, topic: 'Labels', text: 'Use a different label.' });
  f.apply('resolve', { ...task, question: q.question, proposal: q.proposal, choice: 'always' });
  assert.equal(f.record().carried, null);
  f.apply('organize', f.review({ mode: 'private' }));
  assert.equal(f.record().mode, 'private');
  assert.throws(() => f.run('retire', { ...task, rule: first.rule, restore: first.revision }));
  assert.equal(f.context().rules[0].text, 'Use a different label.');
});

test('coverage drops superseded, retired and fully revoked selections without hiding their active siblings', t => {
  const f = fixture(t);
  f.publish(2, 3);
  f.publish(6, 6, other);
  const labels = f.decide(4);
  const order = f.decide(7, 'Order number');
  f.update();
  assert.equal(f.record().carried.grants.length, 2);
  assert.equal(f.record().carried.rules.length, 2);
  f.apply('publish', { ...doc, target: other.work, revoke: true });
  assert.deepEqual(f.record().carried.grants.map(g => g.work), [task.work]);
  f.apply('retire', { ...task, rule: labels.rule });
  assert.deepEqual(f.record().carried.rules.map(r => r.id), [order.rule]);
  assert.equal(f.page().text, original.slice(1, 3).join('\n'));
  f.apply('retire', { ...task, rule: order.rule });
  f.apply('publish', { ...doc, revoke: true });
  assert.equal(f.record().carried, null);
  f.apply('organize', f.review({ mode: 'private' }));
  assert.equal(f.context().references.length, 0);
  assert.equal(f.context().rules.length, 0);
});

test('an older unclassified selection outside current limits is suspended without blocking a safe update', t => {
  const base = mkdtempSync(join(realpathSync(tmpdir()), 'unclassified-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const { run, apply } = device(join(base, 'home'));
  apply('start', { work: 'desk', title: 'Desk' });
  const from = join(base, 'input');
  mkdirSync(from);
  const large = 'A'.repeat(3500);
  const write = suffix => writeFileSync(join(from, 'example.md'), [large, 'Short rule.', suffix].join('\n'));
  write('Draft.');
  apply('import', { ...library, from, format: 'generic' });
  // Older imports allowed these unclassified selections without an organize step.
  const selection = { ...doc, first: 1, last: 1 };
  apply('publish', selection);
  const approve = (line, topic) => {
    const q = run('adopt', { ...doc, first: line, last: line, topic });
    return apply('resolve', { work: 'desk', question: q.question, proposal: q.proposal, choice: 'always' });
  };
  const legacy = approve(1, 'Legacy rule');
  const short = approve(2, 'Safe rule');
  write('A changed draft.');
  const changed = apply('update', { ...library, from });
  assert.equal(changed.suspended.grants.length, 1);
  assert.deepEqual(changed.suspended.rules.map(r => r.id), [legacy.rule]);
  assert.deepEqual(changed.preserved[0].rules.map(r => r.id), [short.rule]);
  const context = run('context', { work: 'desk' });
  assert.deepEqual(context.rules.map(r => r.text), ['Short rule.']);
  assert.equal(context.references.length, 0);
});
