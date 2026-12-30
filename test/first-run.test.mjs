import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { onboardingMenu, suggestFolder, validTitle } from '../src/onboarding.mjs';
import { planSpace } from '../src/install.mjs';
import { wizard } from '../src/wizard.mjs';

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));

function fixture(t) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'first-run-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, "owner's home");
  mkdirSync(home, { mode: 0o700 });
  const env = { HOME: home, PATH: process.env.PATH, TMPDIR: root, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const options = { home, env, lang: 'ko', interactive: true };
  const run = async (answers, flags = {}) => {
    const prompts = [], output = [];
    const result = await wizard({ ...options, ...flags }, async prompt => {
      prompts.push(prompt);
      assert(answers.length, 'Unexpected prompt ' + prompt);
      return answers.shift();
    }, line => output.push(line));
    assert.deepEqual(answers, []);
    return { result, prompts: prompts.join('\n'), output: output.join('\n') };
  };
  const terminal = args => spawnSync(process.execPath, [cli, ...args], { env, cwd: root, encoding: 'utf8', timeout: 15000 });
  return { options, home, env, root, run, terminal };
}

test('a downloaded tree or existing notebook leaves the user with a fresh, previewed destination', async t => {
  const { options, home, run } = fixture(t);
  const taken = join(home, 'Tactpin');
  mkdirSync(join(taken, '.git'), { recursive: true });
  const readme = join(taken, 'README.md');
  writeFileSync(readme, 'Owner content');
  const alternate = join(home, 'Tactpin Notes');
  assert.equal(suggestFolder(home), alternate);
  const review = planSpace(options).preview;
  assert.equal(review.notes.directory, alternate);
  assert(!existsSync(alternate));
  assert.throws(() => planSpace({ ...options, folder: taken }));
  mkdirSync(alternate);
  writeFileSync(join(alternate, 'old.md'), 'another notebook');
  const next = join(home, 'Tactpin Notes 2');
  assert.equal(suggestFolder(home), next);
  const { result, output } = await run(['2', '', '', '', 'APPLY']);
  assert.equal(result.notes.directory, next);
  assert(output.includes('기본 위치') && output.includes(next));
  assert.equal(readFileSync(readme, 'utf8'), 'Owner content');
  assert.equal(readFileSync(join(alternate, 'old.md'), 'utf8'), 'another notebook');
  assert.equal(planSpace(options).preview.notes.directory, next);
});

test('Korean names survive a corrected ID and occupied paths retry before writing', async t => {
  const { home, run } = fixture(t);
  const taken = join(home, 'My Vault');
  mkdirSync(taken);
  writeFileSync(join(taken, 'User.md'), 'Original');
  const { result, output, prompts } = await run(['0', '2', '배송 보고', 'UPPER', 'shipping', 'relative', taken,
    '~/My Vault/Projects', 'You may deploy.', '지연 건수를 먼저 적는다.', 'APPLY']);
  assert.equal(result.id, 'shipping');
  assert.equal(result.title, '배송 보고');
  assert.equal(result.notes.directory, join(taken, 'Projects'));
  assert(readFileSync(result.notes.start, 'utf8').includes('배송 보고'));
  assert.match(output, /영문 소문자/);
  assert.match(output, /기존|비어 있는/);
  assert.match(output, /실행 권한/);
  assert.match(output, /독립 업무/);
  assert.match(output, /context --space shipping/);
  assert.match(output, /try --scope project --lang ko/);
  assert.match(prompts, /업무 폴더 절대 경로/);
  assert.equal(readFileSync(join(taken, 'User.md'), 'utf8'), 'Original');
  assert(!existsSync(join(home, 'Tactpin')));
});

test('the wizard does not follow linked note folders and supports cancelling during a retry', async t => {
  const { home, root, run } = fixture(t);
  const original = join(root, 'keep');
  const alias = join(home, 'Tactpin');
  mkdirSync(original);
  symlinkSync(original, alias);
  const { result } = await run(['2', 'desk', alias, ':cancel']);
  assert.equal(result.cancelled, true);
  for (const path of [join(home, '.tactpin'), join(home, '.local'), join(original, 'Start.md')]) {
    assert(!existsSync(path));
  }
});

test('first-use Git flow retries bad paths and keeps the existing provider when choosing MANUAL', async t => {
  const { home, root, run, env } = fixture(t);
  const repo = join(root, 'project');
  execFileSync('git', ['init', '-q', '--template=', repo], { env });
  const profile = join(home, '.claude/settings.json');
  mkdirSync(join(home, '.claude'));
  const original = '{"enabledPlugins":{"project-memory@sample":true}}';
  writeFileSync(profile, original);
  const { result, output } = await run(['3', root, repo, '0', '3', 'unknown', 'Claude Code',
    'work', '', 'MANUAL', '첫 줄은 요약.', 'APPLY']);
  assert.equal(result.delivery, 'manual');
  assert.equal(result.settingsChanged, false);
  assert.equal(readFileSync(profile, 'utf8'), original);
  assert.match(output, /수동 전달/);
  assert.match(output, /context --project/);
  assert(!output.includes('doctor --observed'));
});

test('machine-readable onboarding includes exact standalone steps, scope and localized diagnostics', t => {
  const { terminal, home } = fixture(t);
  for (const lang of ['en', 'ko']) {
    const menu = JSON.parse(terminal(['onboard', '--lang', lang]).stdout);
    assert.deepEqual(menu, onboardingMenu(lang));
    assert.equal(menu.commands.preview, 'init --id desk --lang ' + lang);
    assert.match(menu.commands.apply, /--apply --confirm TOKEN/);
    assert(menu.steps.some(step => step.includes('--rule-stdin')));
  }
  const failed = terminal(['init', '--lang', 'ko', '--id', '배송']);
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /영문 소문자/);
  assert.match(failed.stderr, /--title/);
  assert(!existsSync(join(home, 'Tactpin')));
  const pre = JSON.parse(terminal(['init', '--lang', 'ko', '--id', 'help', '--title', '배송']).stdout);
  assert.match(pre.scope, /독립 업무/);
  assert.match(pre.next, /승인한 기준/);
  assert.equal(pre.title, '배송');
  for (const title of ['배송 보고', 'Shipping notes 2', '1-주차.공지']) assert(validTitle(title));
  for (const title of [null, '', ' not trimmed', '<tag>', 'a\nb', '가'.repeat(81)]) assert(!validTitle(title));
});
