import assert from 'node:assert/strict';
import {
  chmodSync, cpSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { notesPlan, readNote, refreshNotes } from '../src/notes.mjs';
import { fingerprint } from '../src/records.mjs';

const read = path => readFileSync(path, 'utf8');
const draft = directory => join(directory, 'inbox', 'Notes.md');
const marker = directory => join(directory, '.tactpin-notes.json');
const emptyState = () => ({ items: [], tasks: [] });
function fixture(t) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'notes-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, "owner's home");
  mkdirSync(home, { mode: 0o700 });
  return { home, id: 'shop', initial: '# Shop\nLead with impact.\n', base: 'Lead with impact.' };
}

function verifyLinks(path) {
  const links = Array.from(read(path).matchAll(/\]\(([^)]+)\)/g));
  assert(links.length);
  for (const [, link] of links) assert(existsSync(resolve(dirname(path), link)), 'Missing link ' + link);
}

test('a standalone folder works without Git, a bot, a project or an Obsidian configuration', t => {
  const { home } = fixture(t);
  const plan = notesPlan({ home, lang: 'ko' });
  const { directory, start, area, review } = plan.summary;
  assert.equal(directory, join(home, 'Tactpin'));
  assert.equal(area, null);
  assert.equal(review, null);
  assert(!existsSync(directory));
  assert.equal(plan.seal, notesPlan({ home, lang: 'ko' }).seal);
  plan.apply();
  assert.match(read(start), /내 업무 노트/);
  assert.match(read(draft(directory)), /내 메모/);
  assert.equal(lstatSync(directory).mode & 0o777, 0o700);
  for (const path of plan.summary.create) assert.equal(lstatSync(path).mode & 0o777, 0o600);
  verifyLinks(start);
  verifyLinks(draft(directory));
  assert.deepEqual(readdirSync(home), ['Tactpin']);
  assert.deepEqual(readdirSync(directory).sort(), ['.tactpin-notes.json', 'Start.md', 'areas', 'inbox', 'review']);
  const repeat = notesPlan({ home });
  assert.deepEqual(repeat.summary.create, []);
  assert.deepEqual(repeat.summary.update, []);
  assert.equal(read(marker(directory)).includes(home), false);
});

for (const lang of ['en', 'ko']) {
  test(lang + ' workspace keeps prior project links, editable notes and a separate approved excerpt', t => {
    const f = fixture(t);
    const directory = join(f.home, 'Existing Vault', 'Tactpin');
    mkdirSync(dirname(directory));
    const unrelated = join(dirname(directory), 'Root.md');
    writeFileSync(unrelated, 'Keep this.');
    const opts = { ...f, directory, lang, title: 'Store reports',
      initial: '# Working draft\n' + 'Current draft line\n'.repeat(2000),
      excerpt: true, revision: '1234567890abcdef', bytes: 231 };
    const { area, review, start } = notesPlan(opts).apply();
    assert.equal(readNote(opts), opts.initial);
    assert.equal(area, join(directory, 'areas/shop.md'));
    assert.match(read(start), /Store reports/);
    assert.match(read(start), /review-map/);
    assert.match(read(start), lang === 'ko' ? /업무별 노트/ : /Workspaces/);
    assert.match(read(review), lang === 'ko' ? /선택한 부분만/ : /Selected excerpt/);
    assert.match(read(review), /231.*3,000/);
    assert.match(read(review), /1234567890abcdef/);
    assert.match(read(review), /Lead with impact/);
    assert.doesNotMatch(read(review), /Current draft/);
    writeFileSync(area, 'Edited, not yet reviewed.\n');
    writeFileSync(draft(directory), 'My draft');
    assert.deepEqual(refreshNotes(opts), []);
    assert.equal(readNote(opts), 'Edited, not yet reviewed.\n');
    assert.doesNotMatch(read(review), /Edited/);
    const second = notesPlan({ home: f.home, directory, id: 'desk' }).apply();
    for (const path of [start, review, second.review]) verifyLinks(path);
    for (const id of [f.id, 'desk']) {
      assert(read(start).includes('areas/' + id + '.md'));
      assert(read(start).includes('review/' + id + '.md'));
    }
    assert.equal(read(unrelated), 'Keep this.');
    assert.equal(read(draft(directory)), 'My draft');
    assert.equal(readNote(opts), 'Edited, not yet reviewed.\n');
    assert.equal(read(second.area), '# desk\n');
  });
}

test('the dashboard distinguishes current preferences, withdrawals, exceptions, unanswered gaps and failed checks', t => {
  const f = fixture(t);
  const { review, directory } = notesPlan(f).apply();
  const state = {
    items: [
      { kind: 'decision', status: 'retired', text: 'Retired rule.', closedAt: '2026-06-01T12:00:00Z', source: 'private source' },
      { kind: 'decision', status: 'once', usedBy: 'private-task', text: 'Do this once.' },
      { kind: 'decision', status: 'open', topic: 'Closing line', text: 'Proposed text.' },
      { kind: 'fact', status: 'applied', text: 'Current fact.', refs: ['private ref'] },
      { kind: 'gap', status: 'open', topic: 'Worker output', source: 'private source' },
    ],
    tasks: [
      { id: 'private-task', checks: { includes: ['private literal'] }, status: 'failed', failures: ['includes[0]'] },
      { checks: { before: [['private literal', 'last']] }, status: 'passed' },
      { status: 'stale', failures: ['stale'] },
    ],
  };
  assert.deepEqual(refreshNotes({ ...f, state }), []);
  const page = read(review);
  assert.match(page, /Lead with impact[\s\S]+Current fact/);
  assert.match(page, /Needs your review · 2/);
  assert.match(page, /Closing line/);
  const time = new Date(state.items[0].closedAt);
  const day = [time.getFullYear(),time.getMonth()+1,time.getDate()].map(n => String(n).padStart(2,'0')).join('-');
  assert(page.includes(day + ' · Retired'));
  assert.match(page, /Used once/);
  assert.match(page, /Retired rule/);
  assert.doesNotMatch(page.slice(0, page.indexOf('## Needs')), /Retired rule/);
  assert.match(page, /Failed · Required text #1/);
  assert.match(page, /Passed · Order/);
  assert.match(page, /Earlier instructions/);
  assert.doesNotMatch(page, /Do this once|Proposed text|private (?:source|ref|literal)|private-task|includes\[0\]/i);
  assert(!read(marker(directory)).includes('Current fact.'));
});

test('generated Markdown does not activate links or export local paths, credential-like strings or unreviewed suggestions', t => {
  const f = fixture(t);
  const base = ['# Order review', f.home, 'https://example.invalid', '![img](https://example.invalid/logo)',
    'Key is private', 'token=test-placeholder'].join('\n');
  const { start, review } = notesPlan({ ...f, title: '[[unknown]]', base }).apply();
  assert(!read(start).includes('unknown'));
  assert(!read(review).includes(f.home));
  assert.doesNotMatch(read(review), /example\.invalid|test-placeholder/);
  assert.match(read(review), /Private line hidden/);
});

test('manual edits to generated files survive every refresh and later registrations', t => {
  const f = fixture(t);
  const { start, review, directory } = notesPlan(f).apply();
  writeFileSync(start, 'My index');
  writeFileSync(review, 'My view');
  const originalMarker = read(marker(directory));
  const warnings = refreshNotes({ ...f, state: emptyState() });
  assert.equal(warnings.length, 2);
  assert.equal(read(marker(directory)), originalMarker);
  assert.deepEqual(notesPlan(f).summary.conflicts.sort(), [start, review].sort());
  const second = notesPlan({ ...f, id: 'desk' });
  assert.deepEqual(second.summary.conflicts, [start]);
  second.apply();
  assert.equal(read(start), 'My index');
  assert.equal(read(review), 'My view');
  assert.equal(refreshNotes(f).length, 2);
});

test('ordinary folders expose linked decision, fact, follow-up and check pages without raw answers', t => {
  const f = fixture(t);
  const { directory, review } = notesPlan({ ...f, lang: 'ko' }).apply();
  const state = {
    items: [
      { kind: 'decision', topic: '보고', status: 'applied', text: '주문을 먼저 보고합니다.' },
      { kind: 'fact', topic: '근거', status: 'applied', text: '검사 일수는 7일입니다.' },
      { kind: 'decision', topic: '기한', status: 'open', text: 'private draft',
        interview: { status: 'answered', answer: 'private answer' } },
    ],
    tasks: [{ status: 'passed', checks: { before: [['sensitive literal','last']] } }],
  };
  const opts = { ...f, state, lang: 'ko' };
  assert.deepEqual(refreshNotes(opts), []);
  verifyLinks(review);
  const path = key => join(directory, 'review', key, 'shop.md');
  for (const [key, word] of [['judgment', '주문을'], ['lessons', '7일'], ['loops', '답변 도착'], ['evals', '항목 순서']]) {
    verifyLinks(path(key));
    assert(read(path(key)).includes(word));
    assert(!/private answer|private draft|sensitive literal/.test(read(path(key))));
  }
  writeFileSync(path('judgment'), 'custom history');
  assert.equal(refreshNotes(opts).length, 1);
  assert.equal(read(path('judgment')), 'custom history');
});

test('the pending banner tracks the editable note independently of its approved excerpt', t => {
  const f = fixture(t);
  const opts = { ...f, noteHash: fingerprint(f.initial.trim()), excerpt: true };
  const { area, review, pending } = notesPlan(opts).apply();
  assert.equal(pending, false);
  writeFileSync(area, f.initial + 'Unreviewed draft\n');
  assert.equal(notesPlan(opts).summary.pending, true);
  assert.deepEqual(refreshNotes(opts), []);
  assert.match(read(review), /Draft changes pending/);
  assert.doesNotMatch(read(review), /Unreviewed draft/);
  assert.deepEqual(refreshNotes({ ...opts, noteHash: fingerprint(read(area).trim()) }), []);
  assert.doesNotMatch(read(review), /Draft changes pending/);
  assert.match(read(review), /Lead with impact/);
});

test('folder and note adoption must agree with the private registry', t => {
  const f = fixture(t);
  assert.throws(() => notesPlan({ ...f, requireFolder: true }), /unavailable/);
  const { directory } = notesPlan({ ...f, requireNewFolder: true, requireNew: true }).apply();
  const newProject = { ...f, id: 'desk' };
  assert.throws(() => notesPlan({ ...newProject, requireNewFolder: true }), /another installation/);
  assert.throws(() => notesPlan({ ...newProject, requireExisting: true }), /no registered note/);
  assert.throws(() => notesPlan({ ...f, requireNew: true }), /Another project/);
  const added = notesPlan({ ...newProject, requireNew: true, requireFolder: true }).apply();
  assert(existsSync(added.area));
  renameSync(directory, directory + '-gone');
  mkdirSync(directory);
  assert.throws(() => notesPlan({ ...f, requireExisting: true }), /unavailable/);
  assert.deepEqual(readdirSync(directory), []);
});

test('missing notes and lost folders require an explicit recovery', t => {
  const f = fixture(t);
  const { directory, area } = notesPlan(f).apply();
  rmSync(area);
  assert.throws(() => readNote(f), /missing/);
  assert.throws(() => notesPlan(f), /missing/);
  assert.equal(refreshNotes(f).length, 1);
  assert(!existsSync(area));
  renameSync(directory, directory + '-saved');
  assert.equal(refreshNotes(f).length, 1);
  assert(!existsSync(directory));
});

test('safe path checks reject unsafe roots, occupied folders, shared writes, symlinks and Git ancestors', t => {
  const f = fixture(t);
  const vault = join(f.home, 'vault'), git = join(f.home, 'checkout'), shared = join(f.home, 'shared');
  mkdirSync(vault);
  writeFileSync(join(vault, 'Title.md'), 'Do not touch.');
  mkdirSync(join(git, '.git'), { recursive: true });
  mkdirSync(shared);
  chmodSync(shared, 0o777);
  const linked = join(f.home, 'shortcut');
  symlinkSync(vault, linked);
  const reserved = join(f.home, 'custom-profile');
  for (const directory of ['/', f.home, 'relative', vault, join(git, 'docs'), join(shared, 'inside'),
    join(linked, 'inside'), reserved, join(reserved, 'inside'), join(f.home, '.claude', 'foo'),
    join(f.home, '.tactpin'), join(f.home, '.obsidian'), join(f.home, 'a\nb')]) {
    assert.throws(() => notesPlan({ ...f, directory, exclude: [reserved] }), undefined, directory);
  }
  for (const id of ['../x', '/tmp', 'A', 'a\n', null]) assert.throws(() => notesPlan({ ...f, id }));
  assert.deepEqual(readdirSync(vault), ['Title.md']);
  assert(!existsSync(join(git, 'docs')));
});

test('linked or malformed files cannot be read or overwritten', t => {
  const f = fixture(t);
  const { area, directory, review } = notesPlan(f).apply();
  const target = join(f.home, 'target');
  writeFileSync(target, 'Untouched');
  rmSync(area);
  symlinkSync(target, area);
  assert.throws(() => readNote(f));
  assert.throws(() => notesPlan(f));
  rmSync(area);
  linkSync(target, area);
  assert.throws(() => readNote(f));
  rmSync(area);
  writeFileSync(area, Buffer.from([0xff]));
  assert.throws(() => readNote(f));
  writeFileSync(area, f.initial);
  rmSync(review);
  symlinkSync(target, review);
  assert.equal(refreshNotes(f).length, 1);
  assert.equal(read(target), 'Untouched');
  writeFileSync(marker(directory), '{}');
  assert.throws(() => readNote(f), /marker/);
});

test('a late edit, folder swap or project collision invalidates preview', t => {
  const f = fixture(t);
  const { area, directory } = notesPlan(f).apply();
  const p = notesPlan(f);
  writeFileSync(area, 'Owner draft.');
  assert.throws(() => p.apply(), /changed/);
  const q = notesPlan(f);
  renameSync(directory, directory + '-original');
  mkdirSync(directory);
  assert.throws(() => q.apply(), /changed/);
  rmSync(directory, { recursive: true });
  renameSync(directory + '-original', directory);
  writeFileSync(join(directory, 'areas', 'desk.md'), 'Another note.');
  assert.throws(() => notesPlan({ ...f, id: 'desk' }), /Another note/);
});

test('rollback leaves a replacement folder alone even if every byte matches', t => {
  const plan = notesPlan(fixture(t));
  const { directory, start, area } = plan.apply();
  renameSync(directory, directory + '-moved');
  cpSync(directory + '-moved', directory, { recursive: true });
  plan.rollback();
  assert(existsSync(start));
  assert(existsSync(area));
});

test('rollback removes newly installed files and restores the previous index, preserving unrelated owner edits', t => {
  const f = fixture(t);
  const plan = notesPlan(f);
  const { directory, start } = plan.apply();
  const book = read(marker(directory)), index = read(start);
  const second = notesPlan({ ...f, id: 'desk' });
  second.apply();
  second.rollback();
  assert.equal(read(marker(directory)), book);
  assert.equal(read(start), index);
  assert(!existsSync(second.summary.area));
  plan.rollback();
  assert(!existsSync(directory));
  const retry = notesPlan(f);
  const { area } = retry.apply();
  writeFileSync(area, 'Owner changes.');
  retry.rollback();
  assert.equal(read(area), 'Owner changes.');
});

test('display the local calendar day, keeping the ledger timestamp unchanged', t => {
  const f = fixture(t);
  const { review } = notesPlan(f).apply();
  const original = new Date(2026, 10, 18, 0, 15).toISOString();
  const state = { items: [], tasks: [{ checkedAt: original, status: 'passed', checks: { includes:['x'] } }] };
  assert.deepEqual(refreshNotes({ ...f, state }), []);
  assert.match(read(review), /2026-11-18 · Passed/);
  assert.equal(state.tasks[0].checkedAt, original);
});
