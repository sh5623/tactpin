// Black-box checks of the 0.4.0 workspace flow. Every command is the real CLI in a child process.
// The engine is copied into a unique temporary folder and started from that copy, the way a
// downloaded release would be. The repository itself is only read. Each child gets a disposable
// HOME, an empty working folder and a PATH without executables, so it cannot shell out to Git
// and has no real profile, bot folder or project to find.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const engine = fileURLToPath(new URL('../src', import.meta.url));
const id = 'desk';
const preference = '주간 인계 메모는 환불 지연 건을 맨 앞에 적는다.';
const init = ['init', '--lang', 'ko', '--id', id, '--rule-stdin'];
const runtime = '.local/share/tactpin/releases/0.4.0/cli.mjs';
const stat = path => lstatSync(path, { throwIfNoEntry: false });

function copy(from, to) {
  mkdirSync(to, { mode: 0o700 });
  for (const item of readdirSync(from, { withFileTypes: true })) {
    if (item.isDirectory()) copy(join(from, item.name), join(to, item.name));
    else if (item.isFile()) copyFileSync(join(from, item.name), join(to, item.name));
  }
}

// One row per path, with a content digest for files. A created, removed or rewritten entry changes the list.
function tree(root, dir = root) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(item => {
    const path = join(dir, item.name);
    if (item.isDirectory()) return [relative(root, path) + '/', ...tree(root, path)];
    const digest = item.isFile() ? createHash('sha256').update(readFileSync(path)).digest('hex') : 'not a file';
    return [relative(root, path) + ' ' + digest];
  }).sort();
}

function json(result) {
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(result.stdout);
}

function sandbox(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'tactpin-workspace-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const [home, download, bin, temp, cwd] = ['home', 'download', 'bin', 'tmp', 'cwd'].map(name => join(root, name));
  for (const dir of [home, download, bin, temp, cwd]) mkdirSync(dir, { mode: 0o700 });
  copy(engine, join(download, 'src'));
  // PATH is an empty folder, so the flow has to work without Git or any other tool.
  const env = { HOME: home, PATH: bin, TMPDIR: temp };
  function run(script, args, input, dir) {
    const result = spawnSync(process.execPath, [script, ...args], {
      cwd: dir, env, input, encoding: 'utf8', timeout: 20000,
    });
    assert.ifError(result.error);
    return result;
  }
  // The documented command, run from the downloaded folder: node src/cli.mjs init ...
  const setup = (extra = [], text = preference) => run(join('src', 'cli.mjs'), [...init, ...extra], text, download);
  const installed = (args, input = '') => run(join(home, runtime), args, input, cwd);
  function preview(text) {
    const reply = json(setup([], text));
    // The token is the preview's confirm value, whether the preview is the whole reply or its preview field.
    const { confirm } = reply.preview ?? reply;
    assert(typeof confirm === 'string' && confirm.trim(), 'the preview carries no confirm token');
    return confirm;
  }
  function install() {
    const applied = setup(['--apply', '--confirm', preview()]);
    assert.equal(applied.status, 0, applied.stderr || applied.stdout);
  }
  return { root, home, download, setup, installed, preview, install };
}

test('init previews a confirmation token without writing, and a wrong token applies nothing', t => {
  const box = sandbox(t);
  const untouched = tree(box.root);
  const confirm = box.preview();
  assert.deepEqual(tree(box.root), untouched);
  const altered = confirm.slice(0, -1) + (confirm.endsWith('0') ? '1' : '0');
  // A token belongs to the exact input, so the genuine one is also wrong for another preference.
  const attempts = [[altered, preference], [confirm, '주간 인계 메모는 검색 지연 건을 맨 앞에 적는다.']];
  for (const [token, text] of attempts) {
    const refused = box.setup(['--apply', '--confirm', token], text);
    assert.notEqual(refused.status, 0, 'applied with a token for other changes');
    assert.deepEqual(tree(box.root), untouched);
  }
});

test('applying the previewed init creates the notes and the runtime under HOME, with no hooks or coordinator', t => {
  const box = sandbox(t);
  box.install();
  const note = 'Tactpin/areas/' + id + '.md';
  for (const path of ['Tactpin/Start.md', note, 'Tactpin/review/' + id + '.md', runtime]) {
    assert(stat(join(box.home, path))?.isFile(), 'missing ' + path);
  }
  for (const path of ['.claude/settings.json', '.codex/hooks.json', '.tactpin/coordinator']) {
    assert.equal(stat(join(box.home, path)), undefined, 'unexpected ' + path);
  }
  const read = path => readFileSync(join(box.home, path), 'utf8');
  assert(read(note).includes(preference), 'the note omits the preference');
  assert.match(read('Tactpin/Start.md'), /\p{Script=Hangul}/u, 'Start.md ignores --lang ko');
});

test('the installed CLI serves context, delegate and verify for the space once the download is gone', t => {
  const box = sandbox(t);
  box.install();
  rmSync(box.download, { recursive: true });
  assert.equal(stat(box.download), undefined);
  const space = ['--space', id];
  const context = json(box.installed(['context', ...space]));
  assert.equal(context.id, id);
  assert(typeof context.text === 'string' && context.text.includes(preference), 'context omits the preference');
  assert(typeof context.revision === 'string' && context.revision, 'context has no revision');

  const brief = { task: '환불 지연 두 건을 담은 주간 인계 메모 초안을 써 줘.',
    checks: { includes: ['환불 지연'], endsWith: '담당: 지수' } };
  function delegate() {
    const handoff = json(box.installed(['delegate', ...space], JSON.stringify(brief)));
    assert(typeof handoff.id === 'string' && handoff.id, 'delegate returned no task ID');
    assert(typeof handoff.prompt === 'string' && [preference, brief.task].every(part => handoff.prompt.includes(part)),
      'the handoff prompt lacks the preference or the task');
    return handoff.id;
  }
  const verify = (task, answer) => box.installed(['verify', ...space, '--task', task], answer);
  const draft = '환불 지연 두 건을 먼저 정리했습니다.';
  // A response that misses a check exits 2 and names the unmet check. A fresh handoff can then pass.
  const first = delegate();
  const missed = verify(first, draft);
  assert.equal(missed.status, 2, missed.stderr || missed.stdout);
  const gap = JSON.parse(missed.stdout);
  assert.deepEqual([gap.id, gap.ok, gap.failures], [first, false, ['endsWith']]);
  const second = delegate();
  const passed = json(verify(second, draft + '\n담당: 지수'));
  assert.deepEqual([passed.id, passed.ok, passed.failures], [second, true, []]);
});
