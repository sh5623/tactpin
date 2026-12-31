// Synthetic libraries only. Every tree is built in a temporary folder and removed afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync,
  symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { kinds, limits, scanLibrary, transferPlan } from '../src/transfer.mjs';

const sha = data => createHash('sha256').update(data).digest('hex');
// Assembled at run time, so this file holds no credential-shaped text.
const token = 'gh' + 'p_' + 'A1b2C3d4'.repeat(5);

function fixture(t) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'tactpin-transfer-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const put = (file, content, mode = 0o600) => {
    mkdirSync(dirname(join(base, file)), { recursive: true, mode: 0o700 });
    writeFileSync(join(base, file), content, { mode });
  };
  return { base, put };
}

// An old private wiki: six trees, top-level pages, and the machinery that must never be applied.
function wiki(f, name = 'wiki') {
  const put = (file, content, mode) => f.put(name + '/' + file, content, mode);
  put('README.md', '# Wiki\n[shop](areas/shop.md) [support](areas/support.md) `[[example]]`\n');
  put('DESIGN.md', 'Why the wiki is shaped this way.\n');
  put('rules.md', 'Shared rule. See [[shop]].\n');
  put('areas/shop.md', '# Shop\nOrder failures first. See [pricing](../judgment/pricing.md).\n');
  put('areas/support.md', '# Support\nTicket backlog first.\n');
  put('judgment/pricing.md', 'Never discount twice.\n');
  put('judgment/support-tone.md', 'Short replies.\n');
  put('lessons/returns.md', '---\narea: shop\n---\nReturns need a photo.\n');
  put('loops/weekly.md', 'Run {{BRAIN}}/tools/lint.mjs every Monday.\n');
  put('evals/pricing-check.md', '- expected: one discount\n');
  put('inbox/idea.md', 'Compare [[shop]] with [[support]].\n');
  put('kit/setup.md', 'kit\n');
  put('templates/page.md', 'template\n');
  put('tools/lint.mjs', "import { writeFileSync } from 'node:fs';\nwriteFileSync(new URL('../RAN', import.meta.url), 'x');\n");
  put('tools/README.md', 'tool notes\n');
  put('hooks/pre.sh', '#!/bin/sh\ntouch "$(dirname "$0")/../RAN"\n', 0o700);
  put('config/settings.md', 'settings\n');
  put('.obsidian/app.json', '{}');
  put('.env', 'X=1\n');
  put('run.sh', '#!/bin/sh\ntouch RAN\n', 0o700);
  put('script.md', '#!/bin/sh\ntouch RAN\n', 0o700);
  put('data.json', '{}');
  return join(f.base, name);
}

function snapshot(dir, prefix = '') {
  return readdirSync(dir).sort().flatMap(name => {
    const path = join(dir, name), info = lstatSync(path);
    const row = [prefix + name, info.mode, info.nlink, info.mtimeMs, info.isFile() ? sha(readFileSync(path)) : ''];
    return info.isDirectory() ? [row, ...snapshot(path, prefix + name + '/')] : [row];
  });
}

test('a structured library lists every ordinary page with its kind and area, and applies no tooling', t => {
  const f = fixture(t), root = wiki(f);
  const scan = scanLibrary(root);
  const expected = {
    'DESIGN.md': ['reference', ''], 'README.md': ['reference', ''], 'rules.md': ['reference', ''],
    'areas/shop.md': ['work', 'shop'], 'areas/support.md': ['work', 'support'],
    'judgment/pricing.md': ['decision', 'shop'], 'judgment/support-tone.md': ['decision', 'support'],
    'lessons/returns.md': ['lesson', 'shop'], 'loops/weekly.md': ['procedure', ''],
    'evals/pricing-check.md': ['check', ''], 'inbox/idea.md': ['inbox', ''],
  };
  assert.equal(scan.format, 'structured');
  assert.deepEqual(scan.files.map(file => file.path), Object.keys(expected).sort());
  assert.deepEqual(Object.fromEntries(scan.files.map(file => [file.path, [file.kind, file.area]])), expected);
  for (const file of scan.files) {
    const raw = readFileSync(join(root, file.path));
    assert.deepEqual(Object.keys(file), ['path', 'hash', 'bytes', 'text', 'kind', 'area', 'review']);
    assert.deepEqual([file.hash, file.bytes, file.text], [sha(raw), raw.length, raw.toString()]);
  }
  assert.deepEqual(scan.areas, ['shop', 'support']);
  assert.deepEqual(scan.files.filter(file => file.review).map(file => file.path), ['loops/weekly.md']);
  assert.deepEqual(scan.issues, [{ path: 'loops/weekly.md', type: 'placeholder', line: 1 }, { path: 'loops/weekly.md', type: 'tool-reference', line: 1 }]);
  assert.deepEqual(scan.skipped.map(row => row.path + ' ' + row.reason), ['.env hidden', '.obsidian hidden', 'config tooling',
    'data.json not-markdown', 'hooks tooling', 'kit tooling', 'run.sh executable', 'script.md executable', 'templates tooling', 'tools tooling']);
  assert(!existsSync(join(root, 'RAN')));
});

test('the source is only read: links, pipes and nested repositories are listed, never followed or opened', t => {
  const f = fixture(t), root = wiki(f), locked = join(root, 'locked');
  f.put('outside.md', 'outside text\n');
  symlinkSync(join(f.base, 'outside.md'), join(root, 'areas/linked.md'));
  symlinkSync(f.base, join(root, 'loop'));
  f.put('wiki/lessons/twin.md', 'one file, two names\n');
  linkSync(join(root, 'lessons/twin.md'), join(root, 'lessons/twin-2.md'));
  f.put('wiki/vendor/.git/HEAD', 'ref: refs/heads/main\n');
  f.put('wiki/vendor/notes.md', 'another repository\n');
  f.put('wiki/judgment/binary.md', Buffer.from([0x41, 0xff, 0xfe, 0x00]));
  f.put('wiki/judgment/huge.md', 'x'.repeat(limits.fileBytes + 1));
  f.put('wiki/locked/page.md', 'unreadable\n');
  let pipe = true;
  try { execFileSync('mkfifo', [join(root, 'inbox/pipe.md')]); } catch { pipe = false; }
  const before = snapshot(root), mode = lstatSync(locked).mode;
  chmodSync(locked, 0o000);
  let scan;
  try { scan = scanLibrary(root, 'auto', { fileBytes: 2 ** 30 }); } finally { chmodSync(locked, mode); }
  assert.deepEqual(snapshot(root), before);
  const reason = Object.fromEntries(scan.skipped.map(row => [row.path, row.reason]));
  assert.deepEqual(['areas/linked.md', 'loop', 'lessons/twin.md', 'lessons/twin-2.md', 'vendor', 'judgment/binary.md', 'judgment/huge.md']
    .map(path => reason[path]), ['symlink', 'symlink', 'hard-link', 'hard-link', 'nested-repository', 'not-text', 'too-large']);
  if (pipe) assert.equal(reason['inbox/pipe.md'], 'not-regular');
  if (process.getuid?.() !== 0) assert.equal(reason.locked, 'unreadable');
  assert(!/outside text|another repository|two names/.test(JSON.stringify(scan)));
  assert(!existsSync(join(root, 'RAN')));
  // The module itself can reach nothing but read calls: no process, network, dynamic import or write API.
  const source = readFileSync(new URL('../src/transfer.mjs', import.meta.url), 'utf8');
  assert.deepEqual([...source.matchAll(/^import \{ ([^}]+) \} from '([^']+)';$/gm)].map(found => found[2] + ': ' + found[1]), [
    'node:buffer: isUtf8', 'node:crypto: createHash',
    'node:fs: closeSync, constants, fstatSync, lstatSync, openSync, opendirSync, readSync, realpathSync',
    'node:path: isAbsolute, posix, resolve, sep']);
  assert.equal(source.match(/^import /gm).length, 4);
  assert.doesNotMatch(source, /import\s*\(|\brequire\b|\beval\b|\bFunction\b|\bprocess\b|globalThis/);
  assert.match(source, /openSync\(path, constants\.O_RDONLY \| constants\.O_NOFOLLOW \| constants\.O_NONBLOCK\)/);
});

test('a page with a possible credential is withheld with its text and reported by rule and line only', t => {
  const f = fixture(t), root = wiki(f);
  f.put('wiki/inbox/secret.md', 'private long text\ntoken: ' + token + '\n');
  f.put('wiki/judgment/key.md', '-----BEGIN ' + 'OPENSSH PRIVATE KEY-----\n');
  f.put('wiki/judgment/careful.md', 'Rotate the token every quarter. password: ask the owner. See [the note](../inbox/secret.md).\n');
  const scan = scanLibrary(root), plan = transferPlan(scan);
  assert.deepEqual(scan.secrets, [{ path: 'inbox/secret.md', rule: 'assigned-secret', line: 2 },
    { path: 'inbox/secret.md', rule: 'github-token', line: 2 }, { path: 'judgment/key.md', rule: 'private-key', line: 1 }]);
  assert.deepEqual(scan.skipped.filter(row => row.reason === 'possible-secret').map(row => row.path), ['inbox/secret.md', 'judgment/key.md']);
  assert.deepEqual(scan.files.filter(file => /secret|key|careful/.test(file.path)).map(file => file.path), ['judgment/careful.md']);
  assert.deepEqual(scan.issues.filter(issue => issue.path === 'judgment/careful.md'),
    [{ path: 'judgment/careful.md', type: 'excluded-link', line: 1, target: '../inbox/secret.md' }]);
  for (const shown of [JSON.stringify(scan), JSON.stringify(plan)]) assert(!shown.includes(token) && !shown.includes('private long text'));
  assert.deepEqual([plan.secrets, plan.counts.secrets, plan.exclusions.reasons['possible-secret']], [scan.secrets, 3, 2]);
});

test('links are resolved inside the library, and broken, excluded, outside and unsafe ones are reported', t => {
  const f = fixture(t), root = wiki(f), path = 'lessons/links.md';
  f.put('wiki/' + path, ['[ok](../areas/shop.md) [[pricing]] [[Shop|alias]] [top](#top) [web](https://example.com/a)',
    '[gone](missing.md) [[nowhere]]', '[tool](../tools/README.md) ![pic](../data.json)',
    '[up](../../outside.md) [abs](/etc/hosts) [js](javascript:alert(1))', '```', '[fenced](fenced.md)', '```', '`[code](code.md)`', ''].join('\n'));
  const scan = scanLibrary(root), plan = transferPlan(scan);
  const issues = [
    { path, type: 'broken-link', line: 2, target: 'missing.md' }, { path, type: 'broken-link', line: 2, target: 'nowhere' },
    { path, type: 'embed', line: 3, target: '../data.json' }, { path, type: 'excluded-link', line: 3, target: '../tools/README.md' },
    { path, type: 'tool-reference', line: 3 },
    { path, type: 'absolute-link', line: 4 }, { path, type: 'outside-link', line: 4 }, { path, type: 'unsafe-link', line: 4 },
  ];
  assert.deepEqual(scan.issues.filter(issue => issue.path === path), issues);
  assert.deepEqual(plan.linkIssues, issues.filter(issue => issue.type !== 'tool-reference'));
  assert.deepEqual(scan.links, { total: 18, internal: 16, external: 1, anchors: 1 });
  const page = scan.files.find(file => file.path === path);
  assert.deepEqual([page.kind, page.area, page.review], ['lesson', 'shop', true]);
});

test('the plan carries no page text, and its digest follows content, not location', t => {
  const f = fixture(t), one = wiki(f, 'one'), two = wiki(f, 'two');
  const scan = scanLibrary(one), plan = transferPlan(scan);
  assert.deepEqual(transferPlan(scanLibrary(two)), plan);
  assert.match(plan.digest, /^[0-9a-f]{64}$/);
  const shown = JSON.stringify(plan);
  assert(!shown.includes('"text"') && !shown.includes('Order failures first') && !shown.includes(f.base));
  assert.deepEqual(plan.counts, { files: 11, bytes: scan.files.reduce((sum, file) => sum + file.bytes, 0), review: 1, unassigned: 6,
    kinds: { work: 2, decision: 2, lesson: 1, procedure: 1, check: 1, inbox: 1, reference: 3 }, areas: { shop: 3, support: 2 },
    excluded: 10, secrets: 0 });
  assert.deepEqual(Object.keys(plan.counts.kinds), [...kinds]);
  assert.deepEqual(plan.exclusions.reasons, { executable: 2, hidden: 2, 'not-markdown': 1, tooling: 5 });
  assert.deepEqual(plan.exclusions.paths, scan.skipped);
  assert.deepEqual(plan.files[0], { path: 'DESIGN.md', hash: scan.files[0].hash, bytes: scan.files[0].bytes, kind: 'reference', area: '', review: false });
  assert.deepEqual([plan.areas, plan.links.total, plan.reviewIssues.length, plan.linkIssues], [['shop', 'support'], 6, 2, []]);
  f.put('two/judgment/pricing.md', 'Never discount twice!\n');
  const changed = transferPlan(scanLibrary(two)).digest;
  f.put('two/extra.png', 'x');
  assert.equal(new Set([plan.digest, changed, transferPlan(scanLibrary(two)).digest]).size, 3);
  scan.files[0].text += ' ';
  assert.throws(() => transferPlan(scan), /does not match its digest/);
  assert.throws(() => transferPlan({ format: 'structured', files: [{ ...scan.files[1], path: '../x.md' }], skipped: [] }), /Unrecognized scan/);
});

test('a 0.5 notes folder, its copied library and a plain tree are told apart, and oversized input is refused', t => {
  const f = fixture(t), notes = join(f.base, 'Tactpin'), plain = join(f.base, 'plain');
  f.put('Tactpin/.tactpin-notes.json', '{"format":"tactpin-notes","version":1}');
  f.put('Tactpin/Start.md', '# Start\n');
  f.put('Tactpin/review/shop.md', 'generated view\n');
  f.put('Tactpin/areas/shop.md', 'Editable note.\n');
  f.put('Tactpin/inbox/Notes.md', 'scratch\n');
  f.put('Tactpin/knowledge/README.md', '# Library\n');
  f.put('Tactpin/knowledge/areas/shop.md', 'Library page.\n');
  f.put('Tactpin/knowledge/judgment/rules.md', 'Applies to [[shop]].\n');
  f.put('Tactpin/knowledge/tools/lint.mjs', 'throw Error("ran");\n');
  const scan = scanLibrary(notes);
  assert.deepEqual([scan.format, scanLibrary(notes, 'v0.5').format, scanLibrary(join(notes, 'knowledge')).format], ['knowledge', 'knowledge', 'structured']);
  assert.deepEqual(scan.files.map(file => [file.path, file.kind, file.area]), [['areas/shop.md', 'work', 'shop'], ['inbox/Notes.md', 'inbox', ''],
    ['knowledge/README.md', 'reference', ''], ['knowledge/areas/shop.md', 'work', 'shop'], ['knowledge/judgment/rules.md', 'decision', 'shop']]);
  assert.deepEqual(scan.skipped.map(row => row.path + ' ' + row.reason),
    ['.tactpin-notes.json hidden', 'Start.md generated-view', 'knowledge/tools tooling', 'review generated-view']);
  assert.deepEqual(scan.issues, []);

  f.put('plain/index.md', '[guide](docs/guide.md)\n');
  f.put('plain/docs/guide.md', '---\narea: shop\n---\nGuide.\n');
  f.put('plain/docs/deep/page.md', 'deep\n');
  f.put('plain/Areas/Health.md', 'A folder that only resembles a tree by letter case.\n');
  f.put('plain/Inbox/Later.md', 'later\n');
  const tree = scanLibrary(plain);
  assert.deepEqual([tree.format, tree.areas, tree.files.length], ['generic', [], 5]);
  assert(tree.files.every(file => file.kind === 'reference' && file.area === '' && !file.review));
  assert.equal(scanLibrary(plain, 'structured').format, 'structured');

  assert.deepEqual([limits.fileBytes, limits.totalBytes, limits.files, limits.depth], [512 * 1024, 64 * 1024 * 1024, 5000, 16]);
  assert.throws(() => scanLibrary(notes, 'auto', { files: 2 }), /Maximum 2 pages/);
  assert.throws(() => scanLibrary(notes, 'auto', { totalBytes: 20 }), /Maximum 20 bytes/);
  assert.throws(() => scanLibrary(notes, 'auto', { entries: 3 }), /Too many entries/);
  assert.deepEqual(scanLibrary(plain, 'auto', { fileBytes: 10, depth: 1 }).skipped.map(row => row.path + ' ' + row.reason),
    ['Areas/Health.md too-large', 'docs/deep too-deep', 'docs/guide.md too-large', 'index.md too-large']);
  symlinkSync(plain, join(f.base, 'alias'));
  for (const bad of ['plain', plain + '/', join(plain, 'index.md'), join(f.base, 'missing'), join(f.base, 'alias'), '/', null]) {
    assert.throws(() => scanLibrary(bad), /unlinked absolute directory/);
  }
  assert.throws(() => scanLibrary(plain, 'zip'), /Choose a format/);
});
