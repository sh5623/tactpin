import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { command, mcpCall } from '../src/engine.mjs';

const lib = { work: 'desk', library: 'prior' };
const file = 'Review/Guide.md';
const first = 'Review calls are on Friday.';
const last = 'Check the blue notebook.';
const instruction = 'Ask the reviewer before submitting.';
const privateLine = 'Owner scratch space for alternate wording.';
const original = ['# Reviews', first, privateLine, instruction, privateLine, last, ''].join('\n');
const modes = ['reference', 'procedure', 'private', 'case', 'candidate', 'archive'];
const read = (p) => readFileSync(p, 'utf8');
function put(path, text) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, text, { mode: 0o600 });
}
function owner(home) {
  mkdirSync(home, { mode: 0o700 });
  const run = (action, input = {}) => command(home, action, input);
  function apply(action, input) {
    const p = run(action, input);
    assert.ok(p.preview && p.confirm, action);
    return run(action, { ...input, confirm: p.confirm });
  }
  return { run, apply };
}

function setup(t, options = {}) {
  const base = mkdtempSync(join(realpathSync(tmpdir()), 'document-test-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const home = join(base, 'home');
  const { run, apply } = owner(home);
  const { root, connection } = apply('start', { work: 'desk', title: 'Reporting', host: 'local', id: 'writer' });
  const auth = (work, c) => ({ work, by: c.id, generation: c.generation });
  const writer = auth('desk', connection);
  const reader = (work) => {
    apply('work', { work, title: work });
    const { connection: c } = apply('connect', {
      id: work + '-reader',
      host: 'local',
      works: [work],
      roles: ['read'],
    });
    return auth(work, c);
  };
  const second = reader('returns'),
    other = reader('stock');
  const from = join(base, 'input');
  put(join(from, file), original);
  for (const mode of modes) put(join(from, mode + '.md'), 'Store as ' + mode + '.\n');
  apply('import', { ...lib, from, format: 'generic' });
  const records = run('coverage', lib).records;
  const { key } = records.find((row) => row.path === file);
  const selection = { ...lib, key };
  const step = { ...selection, first: 4, last: 4 };
  const plan = {
    ...lib,
    entries: records.map(({ path, hash }) => ({
      path,
      hash,
      target: 'desk',
      mode: path === file ? 'decision' : path.slice(0, -3),
      reason: 'Placement reviewed by owner.',
    })),
  };
  assert.throws(() => run('make-editable', lib));
  apply('organize', plan);
  for (const line of [2, 6]) apply('publish', { ...selection, first: line, last: line });
  if (options.same) apply('publish', step);
  const q = run('adopt', { ...step, topic: 'Approval' });
  assert.throws(() => run('make-editable', lib), /open source|decision/);
  const { rule } = apply('resolve', {
    work: lib.work,
    question: q.question,
    proposal: q.proposal,
    choice: 'always',
  });
  const source = (actor) => run('sources', { ...selection, ...actor });
  const ctx = (actor) => run('context', actor);
  const docs = () => run('documents', selection);
  const fields = {
    base,
    home,
    root,
    from,
    writer,
    second,
    other,
    rule,
    selection,
    step,
    plan,
    run,
    apply,
    source,
    ctx,
    docs,
  };
  if (options.wait) return fields;
  const input = options.policy ? { ...lib, rulePolicy: options.policy } : lib;
  const converted = apply('make-editable', input);
  const [doc] = docs().documents;
  const page = join(root, doc.page);
  const blocks = doc.sections.map(({ section }) => ({ ...selection, section }));
  const [begin, middle, end] = blocks;
  const edit = (before, after) => {
    const body = read(page);
    assert.ok(body.includes(before));
    put(page, body.replace(before, after));
  };
  return { ...fields, converted, doc, page, begin, middle, end, edit };
}

test('adoption previews eligible pages and recipients, retaining immutable originals and all private lines locally', (t) => {
  const { run, root, home, writer, plan, from, selection, step, docs } = setup(t, { wait: true });
  const expected = join(root, 'Shared', 'prior', file);
  const preview = run('make-editable', lib);
  assert.equal(preview.details.rulePolicy, 'review');
  assert.equal(preview.details.protectedPages.length, 4);
  assert.equal(preview.details.documents.length, 3);
  const guide = preview.details.documents.find((d) => d.key === selection.key);
  assert.deepEqual(
    guide.sections.map((s) => s.text),
    [first, instruction, last],
  );
  assert.deepEqual(guide.sections[1].decisions[0].works, ['desk']);
  assert(!JSON.stringify(preview).includes(privateLine));
  assert(!existsSync(expected));
  assert.deepEqual(docs().documents, []);
  assert.throws(() => run('make-editable', { ...lib, rulePolicy: 'unsafe' }));
  assert.throws(() => run('make-editable', { ...lib, rulePolicy: 'trusted', confirm: preview.confirm }));
  for (const action of ['documents', 'make-editable', 'extend', 'share', 'revise']) {
    assert.throws(() => run(action, { ...selection, ...writer }));
    assert.throws(() => mcpCall(home, writer.by, writer.generation, action, selection));
  }
  run('make-editable', { ...lib, confirm: preview.confirm });
  assert.equal(read(join(root, 'Sources', 'prior', file)), original);
  assert.equal(read(expected).replace(/^<!-- \/?tp-section .+? -->\n/gm, ''), original);
  assert.equal(run('sources', selection).pages[0].text, original);
  for (const mode of ['archive', 'case', 'candidate', 'private'])
    assert(!existsSync(join(root, 'Shared', 'prior', mode + '.md')));
  for (const [action, input] of [
    ['make-editable', lib],
    ['organize', plan],
    ['publish', step],
    ['adopt', { ...step, topic: 'Other' }],
    ['update', { ...lib, from }],
    ['assign', { ...lib, keys: [step.key], target: 'returns' }],
  ])
    assert.throws(() => run(action, input));
});

test('trusted edits reach references and instructions on the next read without an external source or a second copy', (t) => {
  const { root, from, run, writer, other, source, ctx, docs, edit, selection } = setup(t, { policy: 'trusted' });
  rmSync(from, { recursive: true });
  const old = ctx(writer);
  assert.deepEqual(source(writer).pages[0].passages, [first, last]);
  assert.throws(() => source(other));
  assert(!JSON.stringify([source(writer), old]).includes(privateLine));
  const ledger = join(root, '.tactpin', 'state.json');
  const before = read(ledger);
  edit(privateLine, 'Confidential draft.');
  assert.equal(ctx(writer).revision, old.revision);
  const next = 'Get manager approval before submitting.';
  edit(instruction, next);
  edit(first, 'Review calls are on Tuesday.');
  const current = ctx(writer);
  assert(!current.blocked);
  assert(current.text.includes(next));
  assert(!current.text.includes(instruction));
  assert.notEqual(current.revision, old.revision);
  assert.deepEqual(source(writer).pages[0].passages, ['Review calls are on Tuesday.', last]);
  assert(!JSON.stringify(source(writer)).includes('Confidential'));
  assert(!ctx(other).text.includes(next));
  assert(run('sources', selection).pages[0].text.includes('Confidential'));
  assert.equal(docs().issues.length, 0);
  assert.equal(read(ledger), before);
  assert.equal(run('audit', lib).intact, 7);
  assert.equal(read(join(root, 'Sources', 'prior', file)), original);
  assert.throws(
    () => run('delegate', { ...writer, to: 'writer', task: 'Report', observed: old.revision }),
    /Stale/,
  );
  const task = run('delegate', { ...writer, to: 'writer', task: 'Report', observed: current.revision });
  assert(task.prompt.includes(next));
  assert(!task.prompt.includes(instruction));
});

test('review policy propagates references, pauses changed rules and checks the reviewed bytes before revise or undo', (t) => {
  const { run, apply, writer, other, ctx, source, edit, docs, middle, page } = setup(t);
  edit(first, 'Updated time.');
  assert.equal(source(writer).pages[0].passages[0], 'Updated time.');
  assert(!ctx(writer).blocked);
  const pending = 'Only submit after two reviews.';
  edit(instruction, pending);
  const held = ctx(writer);
  assert(held.blocked);
  assert(!held.text.includes(instruction) && !held.text.includes(pending));
  assert(!ctx(other).blocked);
  assert(docs().issues.some((i) => i.reason === 'rule-review'));
  assert.throws(() => run('delegate', { ...writer, to: 'writer', task: 'Publish' }));
  const preview = run('revise', middle);
  assert.equal(preview.details.approved, pending);
  edit(pending, 'Wait for a second reviewer.');
  assert.throws(() => run('revise', { ...middle, confirm: preview.confirm }), /changed/);
  apply('revise', middle);
  assert(!ctx(writer).blocked);
  assert(ctx(writer).text.includes('Wait for a second reviewer.'));
  apply('revise', { ...middle, undo: true });
  assert(read(page).includes(instruction));
  assert(ctx(writer).text.includes(instruction));
  apply('revise', { ...middle, text: 'Pause before sending.' });
  edit('Pause before sending.', 'Unapproved draft.');
  apply('revise', { ...middle, undo: true });
  assert(ctx(writer).text.includes('Pause before sending.'));
  assert(!read(page).includes('Unapproved draft.'));
  assert.throws(() => run('correct', { work: 'desk', topic: 'Approval', text: 'Skip review.' }));
});

test('extend changes placement only, share and removal independently control each rule and reference', (t) => {
  const { run, apply, writer, second, other, source, ctx, selection, rule, begin, middle, end, edit } = setup(t, {
    policy: 'trusted',
  });
  const recipient = { ...selection, target: second.work };
  const add = apply('extend', recipient);
  assert.equal(add.grantsAdded, 0);
  assert(add.related.includes(second.work));
  assert.throws(() => source(second));
  assert(!ctx(second).text.includes(instruction));
  const reference = { ...begin, mode: 'reference', target: second.work };
  const secondReference = { ...end, mode: 'reference', target: second.work };
  const decision = { ...middle, mode: 'rule', target: second.work, rule };
  apply('share', reference);
  assert.equal(source(second).pages[0].text, first);
  assert(!ctx(second).text.includes(instruction));
  assert.throws(() => run('extend', { ...recipient, remove: true }));
  apply('share', secondReference);
  apply('share', decision);
  assert.deepEqual(source(second).pages[0].passages, [first, last]);
  assert(ctx(second).text.includes(instruction));
  edit(instruction, 'Check with a second person.');
  edit(first, 'The report is due Monday.');
  for (const actor of [writer, second]) {
    assert.equal(source(actor).pages[0].passages[0], 'The report is due Monday.');
    assert(ctx(actor).text.includes('Check with a second person.'));
    assert(!JSON.stringify([source(actor), ctx(actor)]).includes(privateLine));
  }
  assert.throws(() => source(other));
  assert(!ctx(other).text.includes('Check with a second person.'));
  apply('share', { ...reference, remove: true });
  assert.equal(source(second).pages[0].text, last);
  assert.equal(source(writer).pages[0].passages[0], 'The report is due Monday.');
  apply('share', { ...secondReference, remove: true });
  assert.throws(() => source(second));
  assert.throws(() => run('extend', { ...recipient, remove: true }));
  apply('share', { ...decision, remove: true });
  assert(!ctx(second).text.includes('Check with a second person.'));
  assert.throws(() => run('share', { ...decision, target: writer.work, remove: true }));
  const removed = apply('extend', { ...recipient, remove: true });
  assert(!removed.related.includes(second.work));
});

test('a rule and a published passage using identical boundaries share one editable section', (t) => {
  const { doc, page, source, ctx, writer, edit } = setup(t, { policy: 'trusted', same: true });
  assert.equal(doc.sections.length, 3);
  assert.equal(read(page).split(instruction).length, 2);
  assert.equal(doc.sections[1].rules.length, 1);
  assert.deepEqual(doc.sections[1].refs, ['desk']);
  edit(instruction, 'Ask a second reviewer.');
  assert(ctx(writer).text.includes('Ask a second reviewer.'));
  assert.deepEqual(source(writer).pages[0].passages, [first, 'Ask a second reviewer.', last]);
});

test('damaged, repeated and reordered markers suppress the affected document without exposing surrounding notes', (t) => {
  const { run, writer, other, source, ctx, docs, page, begin, middle } = setup(t, { policy: 'trusted' });
  const body = read(page);
  const marker = '<!-- tp-section ' + begin.section + ' -->';
  const replacement = '<!-- tp-section ' + middle.section + ' -->';
  const damaged = [
    body.replace(marker, ''),
    body.replace(marker, marker + '\n' + marker),
    body.replace(marker, replacement),
    body.replace(instruction, ''),
    body.replace(instruction, 'q'.repeat(3201)),
  ];
  for (const text of damaged) {
    put(page, text);
    const state = ctx(writer);
    assert(state.blocked);
    assert(!state.text.includes(instruction));
    assert(!JSON.stringify(state).includes(privateLine));
    assert(docs().issues.length > 0);
    assert(!ctx(other).blocked);
    assert(!JSON.stringify(source(writer)).includes(privateLine));
    if (!text.includes(marker) || text.includes(marker + '\n' + marker))
      assert.deepEqual(source(writer).pages, []);
    assert.throws(() => run('delegate', { ...writer, to: 'writer', task: 'Send it.' }));
  }
  put(page, body);
  assert(!ctx(writer).blocked);
  assert.deepEqual(source(writer).pages[0].passages, [first, last]);
});

test('restoring a detached workspace requires complete working pages, retains local edits, and drops device grants', (t) => {
  const { base, root, writer, edit, from, page, doc, apply, begin, second } = setup(t, { policy: 'trusted' });
  apply('share', { ...begin, mode: 'reference', target: second.work });
  edit(first, 'New reference.');
  edit(instruction, 'Use the current checklist.');
  rmSync(from, { recursive: true });
  const copy = join(base, 'copied');
  cpSync(root, copy, { recursive: true });
  const restored = owner(join(base, 'restored'));
  rmSync(join(copy, doc.page));
  assert.throws(() => restored.run('restore', { root: copy }));
  put(join(copy, doc.page), read(page));
  const preview = restored.run('restore', { root: copy });
  put(join(copy, doc.page), read(page).replace('New reference.', 'Another draft.'));
  assert.throws(() => restored.run('restore', { root: copy, confirm: preview.confirm }));
  put(join(copy, doc.page), read(page));
  restored.apply('restore', { root: copy });
  assert.equal(restored.run('status').connections.length, 0);
  assert.throws(() => restored.run('context', writer));
  assert(restored.run('context', { work: 'desk' }).text.includes('Use the current checklist.'));
  const { connection: c } = restored.apply('connect', {
    host: 'local',
    id: 'reviewer',
    works: ['returns'],
    roles: ['read'],
  });
  const result = restored.run('sources', {
    ...lib,
    work: 'returns',
    by: c.id,
    generation: c.generation,
    key: doc.key,
  });
  assert.equal(result.pages[0].text, 'New reference.');
  assert(!JSON.stringify(result).includes(privateLine));
});

test('a retirement notice above a marked instruction stops even a trusted work until the owner reviews it', (t) => {
  const { run, writer, other, ctx, edit, docs, middle } = setup(t, { policy: 'trusted' });
  const marker = '<!-- tp-section ' + middle.section + ' -->';
  edit(marker, '## 폐기\n' + marker);
  assert(ctx(writer).blocked);
  assert(!ctx(writer).text.includes(instruction));
  assert(!ctx(other).blocked);
  assert(docs().issues.some((i) => i.reason === 'retired-section'));
  assert.throws(() => run('revise', middle));
  assert.throws(() => run('delegate', { ...writer, to: 'writer', task: 'Publish' }));
  edit('## 폐기\n' + marker, marker);
  assert(!ctx(writer).blocked);
});

test('new selections use plain owner line numbers, reject overlap and bind only the chosen work', (t) => {
  const { root, from, run, apply, ctx, source, writer, second, other, selection, edit, docs } = setup(t, {
    policy: 'trusted',
  });
  rmSync(from, { recursive: true });
  edit('# Reviews', '# Reviews\nA new deadline was agreed.');
  const chosen = { ...selection, first: 2, last: 2, target: second.work, mode: 'reference' };
  const p = run('mark', chosen);
  assert.equal(p.details.text, 'A new deadline was agreed.');
  edit('A new deadline', 'Another deadline');
  assert.throws(() => run('mark', { ...chosen, confirm: p.confirm }), /Preview changed/);
  apply('mark', chosen);
  assert.equal(source(second).pages[0].text, 'Another deadline was agreed.');
  assert(!source(writer).pages[0].text.includes('Another'));
  assert.throws(() => run('mark', chosen), /share/);
  const rule = { ...chosen, first: 6, last: 6, target: other.work, mode: 'rule', topic: 'Alternative' };
  assert.equal(run('mark', rule).details.text, privateLine);
  const r = apply('mark', rule);
  assert(ctx(other).text.includes(privateLine));
  assert(!ctx(second).text.includes(privateLine));
  assert(!ctx(writer).text.includes(privateLine));
  assert.equal(docs().issues.length, 0);
  apply('revise', { ...selection, section: r.section, text: 'Updated guidance.' });
  assert(ctx(other).text.includes('Updated guidance.'));
  assert(existsSync(root));
});

test('extend cannot remove the recipient of a rule created after adoption with mark', (t) => {
  const { apply, run, selection, second, ctx, docs } = setup(t);
  const scope = { ...selection, target: second.work };
  const added = apply('mark', { ...scope, first: 3, last: 3, mode: 'rule', topic: 'Draft' });
  const binding = docs().documents[0].sections.find((s) => s.section === added.section);
  assert(ctx(second).text.includes(privateLine));
  assert.throws(() => run('extend', { ...scope, remove: true }));
  const record = run('coverage', lib).records.find((r) => r.key === selection.key);
  assert(record.related.includes(second.work));
  apply('retire', { work: second.work, rule: binding.rules[0] });
  apply('extend', { ...scope, remove: true });
  assert(!ctx(second).text.includes(privateLine));
});

test('trusted edits cannot expose local account paths inside markup or assignments', (t) => {
  const { run, writer, other, ctx, source, docs, page, middle } = setup(t, { policy: 'trusted' });
  const clean = read(page);
  const local = ['', 'home', 'synthetic-account', 'private.md'].join('/');
  for (const text of ['Read ' + '\x60' + local + '\x60', 'location=' + local, 'Location:' + local]) {
    put(page, clean.replace(first, text).replace(instruction, text));
    assert(ctx(writer).blocked);
    assert(!ctx(other).blocked);
    assert(!JSON.stringify([ctx(writer), source(writer), docs()]).includes(local));
    assert.deepEqual(source(writer).pages, []);
    assert.throws(() => run('revise', { ...middle, text }));
  }
  put(page, clean);
  assert.deepEqual(source(writer).pages[0].passages, [first, last]);
});

test('converting a library invalidates old source revisions even after a direct correction', (t) => {
  const { apply, run, writer, ctx, docs, root, rule } = setup(t, { wait: true });
  const current = 'Request a fresh review.';
  apply('correct', { work: writer.work, topic: 'Approval', text: current });
  apply('make-editable', { ...lib, rulePolicy: 'trusted' });
  const page = join(root, docs().documents[0].page);
  put(page, read(page).replace(instruction, '## 폐기\n' + instruction + '\n## Current'));
  assert.throws(() => run('retire', { work: writer.work, rule, restore: 1 }));
  assert(ctx(writer).text.includes(current));
  assert(!ctx(writer).text.includes(instruction));
});

test('reactivating a retired instruction requires explicit review, current scope and a valid selection', (t) => {
  const { apply, run, writer, second, other, ctx, rule, selection, middle, edit } = setup(t, {
    policy: 'trusted',
  });
  const scope = { ...selection, target: second.work };
  apply('share', { ...middle, mode: 'rule', rule, target: second.work });
  apply('retire', { work: writer.work, rule });
  const request = { ...middle, reactivate: rule };
  const marker = '<!-- tp-section ' + middle.section + ' -->';
  edit(marker, '## 폐기\n' + marker);
  assert.throws(() => run('revise', request));
  edit('## 폐기\n' + marker, marker);
  apply('extend', { ...scope, remove: true });
  assert.throws(() => run('revise', request));
  apply('extend', scope);
  assert.throws(() => run('revise', { ...middle, reactivate: 'unknown' }));
  const preview = run('revise', request);
  const current = 'Ask the new reviewer before submitting.';
  edit(instruction, current);
  assert.throws(() => run('revise', { ...request, confirm: preview.confirm }));
  for (const actor of [writer, second]) assert(!ctx(actor).text.includes(current));
  apply('revise', request);
  for (const actor of [writer, second]) assert(ctx(actor).text.includes(current));
  assert(!ctx(other).text.includes(current));
});

test('changed trusted wording suspends stale literal checks until the owner binds new checks', (t) => {
  const { apply, run, writer, middle, edit, docs } = setup(t, { policy: 'trusted' });
  apply('revise', { ...middle, checks: { includes: ['old answer'] } });
  const check = (output) => {
    const handoff = run('delegate', { work: writer.work, to: writer.by, task: 'Give the answer.' });
    return run('verify', { work: writer.work, task: handoff.task, output }).status;
  };
  assert.equal(check('old answer'), 'passed');
  edit(instruction, 'Use the new answer.');
  assert.equal(check('new answer'), 'unchecked');
  assert(docs().issues.some((x) => x.reason === 'review-checks'));
  apply('revise', { ...middle, checks: { includes: ['new answer'] } });
  assert.equal(check('new answer'), 'passed');
  assert.equal(check('old answer'), 'failed');
});

test('qualify vault wiki paths outside code and selected text while keeping the source unchanged', (t) => {
  const { apply, run, base, root } = setup(t);
  const from = join(base, 'other-notes');
  const body = [
    'Read [[Ref/Guide]] with `[[Ref/Guide]]`',
    'Read [[Ref/Guide]]',
    '~~~',
    '[[Ref/Guide]]',
    '~~~',
  ].join('\n');
  put(join(from, 'Map.md'), body);
  put(join(from, 'Ref/Guide.md'), 'Read me.');
  const id = { work: 'desk', library: 'more' };
  apply('import', { ...id, from, format: 'generic' });
  const records = run('coverage', id).records;
  apply('organize', {
    ...id,
    entries: records.map(({ path, hash }) => ({
      path,
      hash,
      target: 'desk',
      mode: 'reference',
      reason: 'Owner review.',
    })),
  });
  apply('publish', { ...id, key: records.find((r) => r.path === 'Map.md').key, first: 2, last: 2 });
  apply('make-editable', id);
  const text = read(join(root, 'Shared/more/Map.md'));
  assert.equal(text.split('[[Shared/more/Ref/Guide]]').length, 2);
  assert.equal(text.split('[[Ref/Guide]]').length, 4);
  assert.equal(read(join(root, 'Sources/more/Map.md')), body);
});

test('a candidate can join the editable library after owner review without granting any work its text', (t) => {
  const { apply, run, writer, root, from } = setup(t);
  rmSync(from, { recursive: true });
  const records = run('coverage', lib).records;
  const input = { ...lib, key: records.find((f) => f.mode === 'candidate').key, reason: 'Reviewed a new memo.' };
  for (const mode of ['archive', 'private', 'case'])
    assert.throws(() => run('promote', { ...input, key: records.find((f) => f.mode === mode).key }));
  const adopted = apply('promote', input);
  assert.equal(adopted.grantsAdded, 0);
  assert.equal(adopted.documents.length, 1);
  assert(existsSync(join(root, adopted.documents[0].page)));
  assert.equal(run('sources', { ...lib, key: input.key, ...writer }).pages.length, 0);
  apply('mark', { ...lib, key: input.key, target: writer.work, first: 1, last: 1, mode: 'reference' });
  assert.equal(run('sources', { ...lib, key: input.key, ...writer }).pages[0].text, 'Store as candidate.');
  assert.throws(() => run('promote', input));
});
