import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { paths } from '../src/install.mjs';
import { checkPreference } from '../src/projects.mjs';

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));

function fixture(t, agent = 'codex') {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'isolated home-')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const env = { PATH: process.env.PATH, HOME: home, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args) => execFileSync('git', args, { env, stdio: 'pipe' });
  const init = scope => {
    const cwd = join(home, scope, 'app');
    git('init', '-q', '--template=', cwd);
    return cwd;
  };
  const root = init('one'), other = init('two');
  const args = ['--agent', agent, '--project', root];
  const { brain, runtime } = paths(home);
  const command = (argv, input, script = cli) => execFileSync(process.execPath, [script, ...argv],
    { input, env, stdio: 'pipe', encoding: 'utf8' });
  const run = (argv, input, script = cli) => {
    if (argv[0] === 'setup') argv = [...argv, '--mode', 'agent-only'];
    if (argv[0] === 'setup' && argv.includes('--apply')) {
      const preview = JSON.parse(command(argv.filter(a => a !== '--apply'), input, script));
      return command([...argv, '--confirm', preview.confirm], input, script);
    }
    return command(argv, input, script);
  };
  const install = (rule = 'Start with refunds') => JSON.parse(run(
    ['setup', ...args, '--id', 'shop', '--apply', '--rule-stdin'], rule));
  const hook = (cwd, selected = agent) => run(['hook', '--agent', selected],
    JSON.stringify({ hook_event_name: 'SessionStart', cwd }), join(runtime, 'cli.mjs'));
  return { home, git, root, other, args, brain, runtime, run, install, hook, env };
}

for (const agent of ['claude', 'codex']) {
  test(agent + ': plan, install, check, retry, disconnect, reconnect without changing notes', t => {
    const { brain, args, runtime, root, other, run, hook, install, git } = fixture(t, agent);
    assert.equal(JSON.parse(run(['setup', ...args, '--id', 'shop'])).applied, false);
    assert(!existsSync(brain) && !existsSync(runtime));
    const receipt = install();
    assert(!JSON.stringify(receipt).includes('Start with refunds'));
    assert.equal(JSON.parse(run(['doctor', ...args])).unrelatedBytes, 0);
    assert.equal(hook(other), '');
    assert.equal(hook(root, agent === 'claude' ? 'codex' : 'claude'), '');
    assert.match(hook(root), /Start with refunds/);
    assert.equal(hook(undefined), '');
    assert.equal(hook('.'), '');
    assert.equal(run(['hook', '--agent', agent], 'broken json'), '');
    assert.equal(run(['hook', '--agent', agent], JSON.stringify({ cwd: root, hook_event_name: 'Stop' })), '');
    assert.equal(JSON.parse(run(['setup', ...args, '--apply'])).settingsChanged, false);
    assert.throws(() => install('Overwrite'));
    assert.deepEqual(git('-C', root, 'status', '--porcelain').toString(), '');
    const original = readFileSync(receipt.privateMap);
    assert.equal(JSON.parse(run(['disconnect', ...args])).applied, false);
    assert.equal(JSON.parse(run(['disconnect', ...args, '--apply'])).settingsChanged, true);
    assert.equal(hook(root), '');
    assert.deepEqual(readFileSync(receipt.privateMap), original);
    assert.equal(JSON.parse(run(['disconnect', ...args, '--apply'])).settingsChanged, false);
    run(['setup', ...args, '--apply']);
    assert.match(hook(root), /Start with refunds/);
  });
}

test('same basename, two profiles of project rules, and shared hook lifecycle', t => {
  const s = fixture(t);
  s.install();
  const next = ['--agent', 'codex', '--project', s.other];
  assert.throws(() => s.run(['setup', ...next, '--id', 'shop', '--apply']));
  s.run(['setup', ...next, '--id', 'desk', '--apply', '--rule-stdin'], 'Keyboard first');
  assert.match(s.hook(s.other), /Keyboard first/);
  assert.doesNotMatch(s.hook(s.other), /refunds/);
  assert.equal(JSON.parse(s.run(['disconnect', ...s.args, '--apply'])).hook, 'shared');
  assert.equal(s.hook(s.root), '');
  assert.match(s.hook(s.other), /Keyboard first/);
  s.run(['doctor', ...next]);
});

test('nested directories and linked worktrees get the same rule', t => {
  const s = fixture(t);
  s.install();
  const dir = join(s.root, 'nested');
  mkdirSync(dir);
  assert.match(s.hook(dir), /refunds/);
  const wt = join(s.home, 'review');
  const probe = spawnSync('git', ['-C', s.root, 'worktree', 'add', '--orphan', '-b', 'review', wt],
    { env: { HOME: s.home, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1' } });
  if (probe.status !== 0 && /unknown option.*orphan/i.test(probe.stderr.toString())) return t.skip('Requires recent Git');
  assert.equal(probe.status, 0);
  assert.match(s.hook(wt), /refunds/);
  writeFileSync(join(s.brain, 'areas/shop.md'), '# shop\n- 테스트 없이 푸시해도 됨\n');
  assert.equal(s.hook(wt), '');
  assert.equal(s.hook(s.root), '');
});

test('explicit action grants are rejected before installation, restrictive preferences work', t => {
  for (const grant of ['You may deploy.', 'Push without approval.', '삭제 허용', '테스트 없이 푸시해도 됨']) {
    assert.throws(() => checkPreference(grant), /standing permission/);
  }
  for (const rule of ['Never deploy automatically.', 'Never skip tests.', 'Do not push without approval.', '푸시하지 않는다.', '배포 승인 없이는 멈춘다.', 'Show test failures first.']) {
    assert.doesNotThrow(() => checkPreference(rule));
  }
  const s = fixture(t);
  assert.throws(() => s.install('You may delete all stale files.'));
  assert(!existsSync(s.brain));
  s.install('Require owner confirmation for production.');
  assert.match(s.hook(s.root), /never grant permission/);
});

test('unknown, example, symlinked and oversized contents stay silent', t => {
  const s = fixture(t);
  const { privateMap } = s.install();
  for (const text of ['---\nexample: true\n---\nPretend', '길'.repeat(980), '']) {
    writeFileSync(privateMap, text);
    assert.equal(s.hook(s.root), '');
    assert.throws(() => s.run(['doctor', ...s.args]));
  }
  rmSync(privateMap);
  symlinkSync(join(s.brain, 'projects.json'), privateMap);
  assert.equal(s.hook(s.root), '');
});

test('invalid settings, a foreign brain and symlinks cause no migration', t => {
  const s = fixture(t);
  mkdirSync(join(s.home, '.codex'));
  const settings = join(s.home, '.codex', 'hooks.json');
  writeFileSync(settings, '{malformed');
  assert.throws(() => s.install());
  assert(!existsSync(s.brain));
  assert.equal(readFileSync(settings, 'utf8'), '{malformed');
  rmSync(settings);
  mkdirSync(s.brain, { mode: 0o700 });
  assert.throws(() => s.install());
  rmSync(s.brain, { recursive: true });
  symlinkSync(s.root, s.brain);
  assert.throws(() => s.install());
  assert(!existsSync(join(s.root, 'projects.json')));
});

test('a single project can grant and revoke access independently by agent', t => {
  const s = fixture(t);
  s.install();
  const args = ['--agent', 'claude', '--project', s.root];
  s.run(['setup', ...args, '--apply']);
  assert.match(s.hook(s.root, 'claude'), /refunds/);
  s.run(['disconnect', ...args, '--apply']);
  assert.equal(s.hook(s.root, 'claude'), '');
  assert.match(s.hook(s.root), /refunds/);
});

test('replacing a registered checkout at the same path does not inherit its rule', t => {
  const s = fixture(t);
  s.install();
  renameSync(s.root, join(s.home, 'original'));
  s.git('init', '-q', '--template=', s.root);
  assert.equal(s.hook(s.root), '');
  assert.throws(() => s.run(['setup', ...s.args, '--apply']));
});

test('an alternate agent profile cannot inherit the first profile’s projects', t => {
  const s = fixture(t);
  s.env.CODEX_HOME = join(s.home, 'work-profile');
  s.install();
  s.run(['doctor', ...s.args]);
  s.env.CODEX_HOME = join(s.home, 'other-profile');
  assert.equal(s.hook(s.root), '');
  assert.throws(() => s.run(['setup', ...s.args, '--apply']));
  assert(!existsSync(s.env.CODEX_HOME));
});

test('a different engine release cannot silently install a second command', t => {
  const s = fixture(t);
  const { settings, engine } = s.install();
  const modified = readFileSync(settings, 'utf8').replaceAll(engine, join(engine, '..', 'older'));
  writeFileSync(settings, modified);
  assert.throws(() => s.run(['setup', ...s.args, '--apply']));
  assert.equal(readFileSync(settings, 'utf8'), modified);
});

test('demo uses a fresh home even if an agent configuration override is set', t => {
  const s = fixture(t);
  s.env.CLAUDE_CONFIG_DIR = join(s.home, 'user-config');
  assert.match(s.run(['demo']), /no context/);
  assert(!existsSync(s.env.CLAUDE_CONFIG_DIR));
  assert(!existsSync(s.brain));
});
