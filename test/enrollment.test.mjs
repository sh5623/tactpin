import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { paths, plan, planSpace } from '../src/install.mjs';
import { binding } from '../src/projects.mjs';
import { interview } from '../src/interviews.mjs';

const source = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const read = p => readFileSync(p, 'utf8');
const parse = p => JSON.parse(read(p));
const botCommand = path => read(path).split('\n').find(line => line.includes(' context --agent ')).trim();

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'enroll-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, "owner's home");
  const project = join(root, 'permanent');
  const temporary = join(root, 'alternate');
  const botHome = join(root, 'helper');
  const queueScript = join(botHome, 'scripts/interview/queue.mjs');
  mkdirSync(home, { mode: 0o700 });
  mkdirSync(join(botHome, 'scripts/interview'), { recursive: true, mode: 0o700 });
  writeFileSync(join(botHome, 'SOUL.md'), 'do not change');
  writeFileSync(queueScript, "import fs from 'node:fs'; fs.writeFileSync('invoked','yes'); console.log('[]');");
  const env = { HOME: home, PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args) => execFileSync('git', args, { env, cwd: root, stdio: 'pipe' });
  const init = dir => git('init', '--template=', '-q', '-b', 'main', dir);
  init(project);
  function addWorktree() {
    git('-C', project, '-c', 'user.name=Test', '-c', 'user.email=demo@example.invalid', 'commit', '--allow-empty', '-qm', 'fixture');
    git('-C', project, 'worktree', 'add', '-q', '--detach', temporary);
  }
  function removeWorktree() {
    // Only the ignored local settings file may remain in the synthetic worktree.
    const files = git('-C', temporary, 'status', '--porcelain', '--untracked-files=all').toString();
    assert.equal(files, '', 'Unexpected worktree contents before removal: ' + files);
    git('-C', project, 'worktree', 'remove', temporary);
  }
  const { brain, runtime } = paths(home);
  const installed = join(runtime, 'cli.mjs');
  const opt = { home, env, project, id: 'desk', agent: 'claude', mode: 'existing-bot', botHome, local: true };
  const apply = (options = {}, rule) => plan({ ...opt, ...options }).apply(rule);
  const remove = (dir = project) => apply({ project: dir, remove: true });
  const run = (cmd, args, data = '') => {
    const res = spawnSync(cmd, args, { cwd: root, env, encoding: 'utf8', input: data, timeout: 12000 });
    if (res.error) throw res.error;
    return res;
  };
  function cli(argv, code = 0, data = '') {
    const path = argv[0] === 'init' ? source : installed;
    const response = run(process.execPath, [path, ...argv], data);
    assert.equal(response.status, code, response.stderr || response.stdout);
    return code === 1 ? response.stderr : JSON.parse(response.stdout);
  }
  const shell = line => run('/bin/sh', ['-c', line]);
  const args = ['--agent', 'claude', '--project', project];
  function bindQueue() {
    const next = { ...opt, project: temporary, queueScript };
    const { confirm } = interview(next, brain);
    return interview({ ...next, confirm, apply: true }, brain).commands;
  }
  return { root, home, brain, project, temporary, botHome, opt, git, init, addWorktree, removeWorktree,
    apply, remove, cli, shell, args, bindQueue };
}

test('a detached anchor cannot export questions or retrieve anything from a replacement repository', t => {
  const f = fixture(t);
  f.addWorktree();
  const link = f.apply({ project: f.temporary }, 'Owner scope.');
  const path = link.bot.skill;
  const previous = botCommand(path);
  const original = JSON.parse(f.shell(previous).stdout);
  assert.equal(original.id, 'desk');
  const commands = f.bindQueue();
  f.apply();
  const preview = plan({ ...f.opt, project: f.temporary, remove: true }).preview();
  assert.equal(preview.revokeInterview, true);
  assert.equal(preview.reconnectBot, true);
  f.remove(f.temporary);
  assert(!existsSync(path));
  const staleSync = f.shell(commands.sync);
  assert.equal(staleSync.status, 1);
  assert(!existsSync(join(f.botHome, 'invoked')));
  f.removeWorktree();
  const diagnostic = f.cli(['doctor', ...f.args, '--local'], 2);
  assert.equal(diagnostic.bot.state, 'reconnect');
  assert.equal(diagnostic.configured, false);
  assert.equal(f.cli(['interview', ...f.args]).configured, false);
  f.init(f.temporary);
  f.apply({ project: f.temporary, id: 'other', mode: 'agent-only', botHome: undefined }, 'Secret from the new project.');
  const replaced = f.shell(previous);
  assert.equal(replaced.status, 1);
  assert.equal(replaced.stdout, '');
  assert(!replaced.stderr.includes('Secret from'));
  const preview2 = plan(f.opt).preview();
  assert.equal(preview2.rebindBot, true);
  f.apply();
  assert.equal(JSON.parse(f.shell(botCommand(path)).stdout).id, 'desk');
  assert.equal(f.cli(['doctor', ...f.args, '--local']).configured, true);
  assert.equal(f.cli(['interview', ...f.args]).configured, false);
  assert.equal(f.shell(previous).status, 1);
});

test('removal without disconnect is detected and an approved rebind replaces only the original skill', t => {
  const f = fixture(t);
  f.addWorktree();
  const first = f.apply({ project: f.temporary });
  const old = botCommand(first.bot.skill);
  f.apply();
  f.removeWorktree();
  const diagnostic = f.cli(['doctor', ...f.args, '--local'], 2);
  assert.equal(diagnostic.bot.state, 'reconnect');
  const change = plan(f.opt);
  assert.deepEqual(change.preview().bot.refresh, [first.bot.skill]);
  change.apply();
  const line = botCommand(first.bot.skill);
  assert.notEqual(line, old);
  assert.equal(JSON.parse(f.shell(line).stdout).id, 'desk');
  assert.equal(read(join(f.botHome, 'SOUL.md')), 'do not change');
  assert.equal(f.remove().returnedToSpace, true);
});

test('earlier bot commands and startup receipts expire even after connecting the same path and ID', t => {
  const f = fixture(t);
  const saved = f.apply({}, 'Remember me.');
  const oldCommand = botCommand(saved.bot.skill);
  const initial = JSON.parse(f.shell(oldCommand).stdout);
  const event = { cwd: f.project, hook_event_name: 'SessionStart', session_id: 'session-a' };
  f.cli(['hook', '--agent', 'claude'], 0, JSON.stringify(event));
  const session = ['--session', event.session_id];
  assert.equal(f.cli(['doctor', ...f.args, '--local', ...session]).host.state, 'delivered');
  f.remove();
  assert(f.cli(['context', '--space', 'desk']).text.includes('Remember me.'));
  f.apply();
  const current = JSON.parse(f.shell(botCommand(saved.bot.skill)).stdout);
  assert.notEqual(current.revision, initial.revision);
  assert.equal(f.shell(oldCommand).status, 1);
  assert.equal(f.cli(['doctor', ...f.args, '--local', ...session], 2).host.state, 'unknown');
  assert.equal(f.cli(['doctor', ...f.args, '--local', '--observed', initial.revision], 2).host.state, 'stale');
  f.remove();
  f.apply({ delivery: 'manual', local: false });
  for (const action of ['context', 'delegate', 'doctor']) {
    for (const evidence of [session, ['--observed', initial.revision]]) {
      assert.match(f.cli([action, ...f.args, ...evidence], 1, '{"task":"test","checks":{"includes":["x"]}}'), /manual/i);
    }
  }
});

test('recreating a linked worktree under the same repository requires fresh enrollment', t => {
  const f = fixture(t);
  f.addWorktree();
  const first = f.apply({ project: f.temporary });
  const old = botCommand(first.bot.skill);
  f.apply();
  f.removeWorktree();
  f.git('-C', f.project, 'worktree', 'add', '-q', '--detach', f.temporary);
  assert.equal(f.shell(old).status, 1);
  assert.equal(f.cli(['doctor', ...f.args, '--local'], 2).bot.state, 'reconnect');
  const refresh = plan({ ...f.opt, project: f.temporary });
  assert.equal(refresh.preview().replacedCheckout, true);
  refresh.apply();
  assert.equal(f.shell(old).status, 1);
  assert.equal(f.shell(botCommand(first.bot.skill)).status, 0);
});

test('an unreachable registration requires explicit recovery and a separately approved attachment', t => {
  const f = fixture(t);
  const original = f.apply({}, 'Old rule.');
  const command = botCommand(original.bot.skill);
  const proposal = ['init', '--recover', '--id', 'desk'];
  assert.match(f.cli(proposal, 1), /reachable/);
  renameSync(f.project, join(f.root, 'moved'));
  f.init(f.project);
  const before = parse(join(f.brain, 'projects.json'));
  assert.throws(() => plan(f.opt), /different Git/);
  const review = f.cli(proposal);
  assert.deepEqual(parse(join(f.brain, 'projects.json')), before);
  assert.equal(review.recovery.skills.length, 1);
  assert.match(f.cli([...proposal, '--apply', '--confirm', 'invalid'], 1), /confirm/);
  const applied = f.cli([...proposal, '--apply', '--confirm', review.confirm]);
  assert.equal(applied.removedSkills[0].state, 'removed');
  assert.equal(f.shell(command).status, 1);
  assert(!existsSync(join(f.project, '.claude')));
  assert(f.cli(['context','--space','desk']).text.includes('Old rule.'));
  const setup = plan(f.opt);
  assert.equal(setup.preview().attachingSpace, true);
  setup.apply();
  assert.equal(f.shell(command).status, 1);
  assert(JSON.parse(f.shell(botCommand(original.bot.skill)).stdout).text.includes('Old rule.'));
});

test('a disconnected 0.4 registry can be recovered without adopting an unrelated checkout', t => {
  const f = fixture(t);
  f.apply({ mode: 'agent-only', botHome: undefined }, 'Time to review.');
  const file = join(f.brain, 'projects.json');
  const db = parse(file);
  db.version = 1;
  const old = db.projects[0];
  delete old.epochs;
  delete old.localEpochs;
  writeFileSync(file, JSON.stringify(db));
  assert.throws(() => plan(f.opt), /older/);
  assert.throws(() => binding(f.brain, 'claude', f.project, db.profiles.claude), /predates/);
  old.agents = [];
  old.localRoots = [];
  old.onboarding = {};
  db.profiles = {};
  writeFileSync(file, JSON.stringify(db));
  const restore = planSpace({ ...f.opt, recover: true });
  restore.apply(restore.preview.confirm);
  assert.equal(parse(file).projects.length, 0);
  assert.equal(parse(file).version, 2);
  assert(f.cli(['context','--space','desk']).text.includes('Time to review.'));
});

test('an active standalone bot binding must be restored before Git attachment', t => {
  const f = fixture(t);
  const init = planSpace(f.opt);
  init.apply(init.preview.confirm);
  const file = join(f.brain, 'projects.json');
  const db = parse(file);
  db.transitions = [{ id: 'desk', binding: 'active', epoch: db.spaces[0].spaceEpoch }];
  writeFileSync(file, JSON.stringify(db));
  assert.throws(() => plan(f.opt), /transition --restore/);
  assert.deepEqual(parse(file), db);
  delete db.transitions[0].binding;
  writeFileSync(file, JSON.stringify(db));
  assert.equal(plan(f.opt).preview().attachingSpace, true);
});

test('a 0.4 registration can disconnect only the previous hook template after a Node move', t => {
  const f = fixture(t);
  f.apply({ mode: 'agent-only', botHome: undefined }, 'Keep these notes.');
  const file = join(f.brain, 'projects.json');
  const db = parse(file);
  db.version = 1;
  delete db.projects[0].epochs;
  delete db.projects[0].localEpochs;
  writeFileSync(file, JSON.stringify(db));
  const settings = join(f.project, '.claude', 'settings.local.json');
  const data = parse(settings);
  const quote = s => "'" + s.replaceAll("'", "'\\''") + "'";
  const script = quote(join(f.home, '.local/share/tactpin/releases/0.4.0/cli.mjs'));
  const node = quote(join(f.home, 'old/bin/node'));
  const old = 'export TACTPIN_CALLER_CONFIG="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"; ' +
    'export HOME=' + quote(f.home) + ' CLAUDE_CONFIG_DIR=' + quote(join(f.home, '.claude')) + '; ' +
    'if [ -x ' + node + ' ] && [ -f ' + script + ' ]; then ' + node + ' ' + script + ' hook --agent claude 2>/dev/null || :; fi';
  for (const groups of Object.values(data.hooks)) groups[0].hooks[0].command = old;
  data.theme = 'keep';
  writeFileSync(settings, JSON.stringify(data));
  const preview = f.cli(['disconnect', ...f.args, '--local']);
  assert.equal(preview.hook, 'remove');
  f.cli(['disconnect', ...f.args, '--local', '--apply']);
  assert.deepEqual(parse(settings), { theme: 'keep' });
  assert.equal(parse(file).version, 2);
  assert(f.cli(['context', '--space', 'desk']).text.includes('Keep these notes.'));
});
