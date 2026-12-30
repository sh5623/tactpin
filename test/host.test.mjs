import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync,
  rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { name, version } from '../src/identity.mjs';

const source = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const rule = '주간 보고 첫 줄은 자두 47로 시작한다.';
const sessionId = 'synthetic-session-prune-312';
const event = { hook_event_name: 'SessionStart', session_id: sessionId, source: 'startup' };
const read = file => readFileSync(file, 'utf8');

function fixture(t) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'host-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, "owner's home");
  const host = join(root, 'separate host');
  const project = join(root, 'one', 'app');
  const other = join(root, 'two', 'app');
  const env = { HOME: home, PATH: process.env.PATH, CLAUDE_CONFIG_DIR: join(home, 'profile'),
    GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const hostEnv = { ...env, HOME: host, CLAUDE_CONFIG_DIR: join(host, '.claude') };
  for (const folder of [home, host]) mkdirSync(folder, { mode: 0o700 });
  const git = (...args) => execFileSync('git', args, { env, cwd: root, stdio: 'pipe', encoding: 'utf8' });
  for (const repo of [project, other]) git('init', '--template=', '-q', repo);

  const brain = join(home, '.' + name);
  const installed = join(home, '.local', 'share', name, 'releases', version, 'cli.mjs');
  const local = join(project, '.claude', 'settings.local.json');
  const target = ['--agent', 'claude', '--project', project];
  const invoke = (argv, input = '', script = installed, environment = env) =>
    spawnSync(process.execPath, [script, ...argv], { cwd: root, env: environment, encoding: 'utf8', input, timeout: 10000 });
  function json(argv, input, script) {
    const r = invoke(argv, input, script);
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  }
  const setup = ['setup', ...target, '--id', 'shop', '--local', '--mode', 'agent-only'];
  function install(text) {
    const args = text ? [...setup, '--rule-stdin'] : setup;
    const preview = json(args, text, source);
    assert.ok(preview.confirm);
    return json([...args, '--apply', '--confirm', preview.confirm], text, source);
  }
  const context = () => json(['context', ...target]);
  const settings = () => JSON.parse(read(local));
  function hook(data, cwd = project) {
    const groups = settings().hooks[data.hook_event_name];
    assert.equal(groups.length, 1);
    const [handler] = groups[0].hooks;
    assert.equal(handler.type, 'command');
    assert(new RegExp(groups[0].matcher).test(data.source ?? data.agent_type));
    return execFileSync('/bin/sh', ['-c', handler.command], {
      env: hostEnv, cwd, input: JSON.stringify({ cwd, ...data }), encoding: 'utf8', timeout: 10000,
    });
  }
  function doctor(state, ...args) {
    const r = invoke(['doctor', ...target, '--local', ...args]);
    assert.notEqual(r.status, null);
    if (state === 'unknown' && args.includes('--session')) assert.equal(r.status, 2);
    else assert.equal(r.status === 0, state !== 'stale', r.stderr);
    const data = JSON.parse(r.stdout);
    assert.equal(data.host.state, state);
    assert.match(data.revision, /^[0-9a-f]{16}$/);
    for (const value of [rule, sessionId]) assert(!(r.stdout + r.stderr).includes(value));
    return data;
  }
  return { home, host, brain, project, other, local, target, env, hostEnv, git, setup, json,
    invoke, install, context, settings, hook, doctor };
}

test('the local setting invokes the installed runtime across home boundaries without exposing unrelated maps', t => {
  const f = fixture(t);
  const preview = f.json([...f.setup, '--rule-stdin'], rule, source);
  assert.equal(existsSync(f.local), false);
  assert.equal(existsSync(f.brain), false);
  const wrong = f.invoke([...f.setup, '--rule-stdin', '--apply', '--confirm', preview.confirm], 'Different rule', source);
  assert.notEqual(wrong.status, 0);
  assert.equal(existsSync(f.local), false);
  assert.equal(existsSync(f.brain), false);
  f.install(rule);
  const initial = read(f.local);
  f.install();
  assert.equal(read(f.local), initial);
  assert.equal(f.git('-C', f.project, 'status', '--porcelain'), '');
  assert.equal(existsSync(join(f.env.CLAUDE_CONFIG_DIR, 'settings.json')), false);
  const { id, text, revision } = f.context();
  assert.equal(id, 'shop');
  assert(text.includes(rule));
  assert(text.includes(revision));
  const response = JSON.parse(f.hook(event)).hookSpecificOutput;
  assert.equal(response.hookEventName, 'SessionStart');
  assert.equal(response.additionalContext, text);
  assert.equal(f.hook(event, f.other), '');
  const direct = ['hook', '--agent', 'claude'];
  const payload = JSON.stringify({ ...event, cwd: f.project });
  const wrongProfile = { ...f.env, CLAUDE_CONFIG_DIR: f.hostEnv.CLAUDE_CONFIG_DIR };
  const ignored = f.invoke(direct, payload, undefined, wrongProfile);
  assert.equal(ignored.status, 0);
  assert.equal(ignored.stdout, '');
  const diagnosis = f.invoke(['doctor', ...f.target, '--local'], '', undefined, wrongProfile);
  assert.notEqual(diagnosis.status, 0);
  assert(!(diagnosis.stdout + diagnosis.stderr).includes(rule));
  assert.deepEqual(readdirSync(f.host), []);
  f.json(['disconnect', ...f.target, '--local', '--apply']);
  if (existsSync(f.local)) assert.deepEqual(f.settings(), {});
  assert.equal(f.invoke(direct, payload).stdout, '');
  assert(read(join(f.brain, 'areas', 'shop.md')).includes(rule));
});

test('local setup refuses a tracked Claude settings file without installing anything', t => {
  const f = fixture(t);
  mkdirSync(join(f.project, '.claude'));
  const settings = '{"theme":"keep"}\n';
  writeFileSync(f.local, settings);
  f.git('-C', f.project, 'add', '--force', '--', '.claude/settings.local.json');
  assert.notEqual(f.invoke(f.setup, '', source).status, 0);
  assert.equal(read(f.local), settings);
  assert.equal(existsSync(f.brain), false);
});

test('local settings that became tracked are not overwritten on disconnect', t => {
  const f = fixture(t);
  f.install(rule);
  const original = read(f.local);
  f.git('-C', f.project, 'add', '--force', '--', '.claude/settings.local.json');
  assert.notEqual(f.invoke(['disconnect', ...f.target, '--local', '--apply']).status, 0);
  assert.equal(read(f.local), original);
});

test('a project ignore negation cannot expose a local hook even with an existing exclude rule', t => {
  const f = fixture(t);
  const line = '/.claude/settings.local.json\n';
  writeFileSync(join(f.project, '.gitignore'), '!' + line);
  assert.throws(() => f.install(rule));
  assert(!existsSync(f.local));
  const info = join(f.project, '.git', 'info');
  mkdirSync(info, { recursive: true });
  writeFileSync(join(info, 'exclude'), line);
  assert.throws(() => f.install(rule));
  assert(!existsSync(f.local));
  assert.equal(read(join(f.project, '.gitignore')), '!' + line);
});

test('doctor distinguishes missing, hook-only, observed and stale evidence without storing the raw session', t => {
  const f = fixture(t);
  f.install(rule);
  const { revision } = f.context();
  const session = ['--session', sessionId];
  f.doctor('unknown');
  f.doctor('unknown', ...session);
  f.hook(event);
  f.doctor('delivered', ...session);
  f.doctor('unknown', '--session', 'unrelated');
  f.doctor('current', '--observed', revision);
  const wrong = (revision[0] === '0' ? '1' : '0') + revision.slice(1);
  f.doctor('stale', '--observed', wrong);
  const dir = join(f.brain, 'receipts');
  const files = readdirSync(dir);
  assert.equal(files.length, 1);
  const body = files[0] + read(join(dir, files[0]));
  for (const value of [f.home, f.project, sessionId, rule]) assert(!body.includes(value));
});

test('a reviewed edit makes the old session stale even when its child sees the new rule', t => {
  const f = fixture(t);
  f.install(rule);
  const original = f.context().revision;
  f.hook(event);
  const file = join(f.brain, 'areas', 'shop.md');
  const correction = '마지막 줄에 담당자를 표시한다.';
  writeFileSync(file, read(file) + '- ' + correction + '\n');
  assert.equal(f.hook(event), '');
  const review = ['review-map', ...f.target];
  const wrongProfile = { ...f.env, CLAUDE_CONFIG_DIR: f.hostEnv.CLAUDE_CONFIG_DIR };
  const rejected = f.invoke(review, '', undefined, wrongProfile);
  assert.notEqual(rejected.status, 0);
  assert(!(rejected.stdout + rejected.stderr).includes(correction));
  const { confirm } = f.json(review);
  assert.ok(confirm);
  f.json([...review, '--confirm', confirm]);
  const updated = f.context();
  assert.notEqual(updated.revision, original);
  assert(updated.text.includes(correction));
  f.doctor('stale', '--session', sessionId);
  f.doctor('stale', '--observed', original);
  const child = { hook_event_name: 'SubagentStart', session_id: sessionId, agent_type: 'general-purpose' };
  const result = JSON.parse(f.hook(child)).hookSpecificOutput;
  assert.equal(result.hookEventName, 'SubagentStart');
  assert.equal(result.additionalContext, updated.text);
  f.doctor('stale', '--session', sessionId);
  f.hook({ ...event, session_id: 'fresh-session' });
  f.doctor('delivered', '--session', 'fresh-session');
  f.doctor('current', '--observed', updated.revision);
});
