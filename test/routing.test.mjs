import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync,
  rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { adapterCommand, hookCommand, planAdapter, profilePath } from '../src/adapter.mjs';
import { assertRouting, inspectRouting } from '../src/routing.mjs';
import { name, version } from '../src/identity.mjs';

function fixture(t, agent = 'claude', local = false) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'routing-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const home = join(dir, "owner's space");
  const root = join(dir, 'app');
  const base = join(home, "customer's profile");
  const env = { CLAUDE_CONFIG_DIR: base, CODEX_HOME: base };
  const script = join(home, '.local', 'share', name, 'releases', version, 'cli.mjs');
  const profile = profilePath(agent, home, env);
  const opts = { home, root, profile, agent, script, local };
  mkdirSync(home);
  mkdirSync(root);
  const write = (path, text) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, typeof text === 'string' ? text : JSON.stringify(text));
  };
  const inspect = overrides => inspectRouting({ ...opts, ...overrides });
  const install = () => planAdapter({ ...opts, env, localRoot: local ? root : undefined }).apply();
  const plugin = join(base, 'plugins/cache/market/suite/0.1');
  const index = join(base, 'plugins/installed_plugins.json');
  const project = join(root, '.claude/settings.json');
  const personal = join(root, '.claude/settings.local.json');
  const id = 'suite@market';
  const activate = (rows = [{ installPath: plugin }]) => {
    write(index, { version: 2, plugins: { [id]: rows } });
    write(profile, { enabledPlugins: { [id]: true } });
  };
  return { ...opts, opts, write, inspect, install, plugin, base, index, project, personal, id, activate };
}

function hooks(command, event = 'SessionStart') {
  return { hooks: { [event]: [{ matcher: '.*', hooks: [{ type: 'command', command }] }] } };
}

function blocked(f, label) {
  const result = f.inspect();
  assert.equal(result.safe, false);
  assert(result.conflicts.some(c => c.source === label));
  const hint = result.staleTactpin ? /Disconnect.*Tactpin/ : /--delivery manual/;
  assert.match(result.message, hint);
  assert.throws(() => assertRouting(f.opts), hint);
  assert.doesNotMatch(JSON.stringify(result), /private-value|owner's space|\.mjs/);
}

for (const [agent, local] of [['claude', false], ['claude', true], ['codex', false]]) {
  test(agent + ' ' + (local ? 'local' : 'profile') + ' keeps its exact adapter and leaves unrelated hooks alone', t => {
    const f = fixture(t, agent, local);
    const untouched = hooks('node /opt/tools/check-dependencies.mjs');
    Object.assign(untouched.hooks, hooks('node tools/context.mjs --hook', 'Stop').hooks);
    f.write(f.profile, untouched);
    assert.deepEqual(assertRouting(f.opts), { safe: true, staleTactpin: false, conflicts: [], message: '' });
    f.install();
    assert(f.inspect().safe);
    assert(f.inspect({ script: undefined }).safe);
    assert(!f.inspect({ script: join(f.home, 'replacement.mjs') }).safe);
    const file = local ? f.personal : f.profile;
    const data = JSON.parse(readFileSync(file, 'utf8'));
    data.hooks.SessionStart.push(data.hooks.SessionStart.at(-1));
    f.write(file, data);
    blocked(f, local ? 'local settings' : 'profile hooks');
  });
}

test('a second scope with a current or prior release is a collision', t => {
  const f = fixture(t, 'claude', true);
  f.install();
  assert.equal(f.inspect({ local: false }).safe, false);
  f.write(f.profile, hooks(hookCommand(f.script, 'claude')));
  blocked(f, 'profile hooks');
  f.write(f.profile, hooks(hookCommand(join(dirname(dirname(f.script)), 'older', 'cli.mjs'), 'claude')));
  blocked(f, 'profile hooks');
  assert(f.inspect().staleTactpin);
  assert.doesNotMatch(f.inspect().message, /--delivery manual/);
});

test('an existing context injector cannot mask a later old or edited Tactpin command', t => {
  const f = fixture(t);
  const data = hooks('inject-context');
  f.write(f.profile, data);
  assert.equal(f.inspect().staleTactpin, false);
  data.hooks.SessionStart[0].hooks.push({ type: 'command', command: hookCommand(f.script, f.agent) + ' # private-value' });
  f.write(f.profile, data);
  blocked(f, 'profile hooks');
  assert(f.inspect().staleTactpin);
  f.activate();
  f.write(join(f.plugin, 'hooks/hooks.json'), hooks('tactpin hook --agent claude'));
  assert(f.inspect().staleTactpin);
  const c = fixture(t, 'codex');
  c.write(join(c.base, 'config.toml'), '[[hooks.SessionStart.hooks]]\ncommand = "tactpin hook --agent codex"');
  assert(c.inspect().staleTactpin);
});

test('profile and project injectors appearing after installation block the next lookup', t => {
  const f = fixture(t);
  f.install();
  assert(f.inspect().safe);
  const touched = join(f.home, 'private-value');
  const cmd = 'touch "' + touched + '"; f=/private-value/tools/context.mjs; node "$f" --hook';
  const doc = JSON.stringify(hooks(cmd, 'SubagentStart'));
  f.write(f.project, doc);
  blocked(f, 'project settings');
  assert(!existsSync(touched));
  assert.equal(readFileSync(f.project, 'utf8'), doc);
  f.write(f.project, {});
  assert(f.inspect().safe);
  f.write(f.personal, hooks('printf "{\\"additionalContext\\":\\"private-value\\"}"'));
  blocked(f, 'local settings');
});

test('profile-specific detection never reads the default profile instead', t => {
  const f = fixture(t);
  f.write(join(f.home, '.claude/settings.json'), hooks('node context.mjs --hook'));
  assert(f.inspect().safe);
  assert(!existsSync(f.base));
  f.write(f.profile, hooks('node context.mjs --hook'));
  blocked(f, 'profile hooks');
});

test('a local hook preserves the caller profile as data before switching to the installed home', t => {
  const f = fixture(t, 'claude', true);
  f.install();
  const command = adapterCommand(f.opts);
  assert.equal(command, JSON.parse(readFileSync(f.personal, 'utf8')).hooks.SessionStart[0].hooks[0].command);
  f.write(f.script, 'const e = process.env; console.log(JSON.stringify([e.HOME, e.CLAUDE_CONFIG_DIR, e.TACTPIN_CALLER_CONFIG]))');
  const other = join(f.home, 'alternative');
  for (const dir of [undefined, '', join(other, "profile's $(touch should-not-run)")]) {
    const env = { PATH: process.env.PATH, HOME: other, CLAUDE_CONFIG_DIR: dir, TACTPIN_CALLER_CONFIG: 'unrelated' };
    const result = execFileSync('/bin/sh', ['-c', command], { cwd: f.root, encoding: 'utf8', env });
    assert.deepEqual(JSON.parse(result), [f.home, f.base, dir || join(other, '.claude')]);
    assert(!existsSync(join(f.root, 'should-not-run')));
  }
});

test('local mode also inspects the active host profile without adopting it for ownership checks', t => {
  const f = fixture(t, 'claude', true);
  const elsewhere = join(f.home, 'other profile');
  const callerProfile = join(elsewhere, 'settings.json');
  const inspect = () => f.inspect({ callerProfile });
  f.install();
  assert(inspect().safe);
  f.write(callerProfile, hooks('load-context'));
  assert.equal(inspect().conflicts[0].source, 'caller hooks');
  f.write(callerProfile, { enabledPlugins: { [f.id]: true } });
  const installPath = join(elsewhere, 'plugins/cache/suite');
  f.write(join(elsewhere, 'plugins/installed_plugins.json'), { plugins: { [f.id]: [{ installPath }] } });
  f.write(join(installPath, 'hooks/hooks.json'), hooks('node tools/context.mjs --hook'));
  assert.equal(inspect().conflicts[0].source, 'caller plugins');
  assert(f.inspect().safe);
  f.write(callerProfile, {});
  f.write(f.profile, hooks('inject-context'));
  assert.equal(inspect().conflicts[0].source, 'profile hooks');
  f.write(f.profile, {});
  assert(inspect().safe);
  assert(!f.inspect({ callerProfile: 'relative/path' }).safe);
  assert(!f.inspect({ callerProfile: join(elsewhere, 'unexpected.json') }).safe);
});

test('a recognizable enabled map provider is detected even without a cache index', t => {
  const f = fixture(t);
  const key = 'team-brain@example';
  f.write(f.profile, { enabledPlugins: { [key]: true, 'context7@tools': true } });
  blocked(f, 'enabled plugins');
  f.write(f.personal, { enabledPlugins: { [key]: false } });
  assert(f.inspect().safe);
  f.write(f.project, { enabledPlugins: { 'project-memory@example': true } });
  blocked(f, 'enabled plugins');
});

test('only enabled plugin installations for the selected project count', t => {
  const f = fixture(t);
  const path = join(f.plugin, 'hooks/hooks.json');
  f.write(path, hooks('node /opt/tools/context.mjs --hook'));
  f.activate([{ scope: 'project', projectPath: f.home, installPath: f.plugin }]);
  assert(f.inspect().safe);
  f.activate([{ scope: 'project', projectPath: f.root, installPath: f.plugin }]);
  blocked(f, 'enabled plugins');
  f.write(f.profile, { enabledPlugins: { [f.id]: false } });
  assert(f.inspect().safe);
  f.activate();
  f.write(path, hooks('check-dependencies'));
  assert(f.inspect().safe);
  f.write(path, hooks('node /private-value/context.mjs --hook', 'SubagentStart'));
  blocked(f, 'enabled plugins');
});

test('plugin manifests may contain inline hook declarations or relative hook files', t => {
  const f = fixture(t);
  f.activate({ scope: 'user', installPath: f.plugin });
  const file = join(f.plugin, '.claude-plugin/plugin.json');
  f.write(file, hooks('load-context'));
  blocked(f, 'enabled plugins');
  f.write(file, { hooks: ['./extra/custom.json'] });
  f.write(join(f.plugin, 'extra/custom.json'), hooks('inject-preferences').hooks);
  blocked(f, 'enabled plugins');
  f.write(file, { hooks: '../private-value.json' });
  blocked(f, 'enabled plugins');
});

test('malformed configs, links, path traversal and sensitive hooks never spill into diagnostics', t => {
  const f = fixture(t);
  f.write(f.project, '{"hooks":{},"hooks":{},"key":"private-value"}');
  blocked(f, 'project settings');
  f.write(f.project, '{"hooks":false}');
  blocked(f, 'project settings');
  f.write(f.project, 'private-value');
  blocked(f, 'project settings');
  f.write(f.project, {});
  f.activate([{ installPath: join(f.root, 'private-value') }]);
  blocked(f, 'enabled plugins');
  f.activate();
  f.write(f.index, '{"private-value":null}');
  blocked(f, 'enabled plugins');
  f.activate();
  mkdirSync(dirname(f.plugin), { recursive: true });
  symlinkSync(f.home, f.plugin);
  blocked(f, 'enabled plugins');
  rmSync(f.plugin);
  assert(f.inspect().safe);
  linkSync(f.profile, join(f.home, 'link'));
  blocked(f, 'profile hooks');
  assert(!f.inspect({ root: '../relative-path' }).safe);
  assert(!f.inspect({ agent: 'other' }).safe);
});

test('Codex checks project hooks and inline launch settings, leaving Claude-only sources alone', t => {
  const f = fixture(t, 'codex');
  f.write(f.project, hooks('inject-context'));
  f.write(join(f.base, 'config.toml'), '# context.mjs\nmodel_context_window = 1000\n[[hooks.Stop.hooks]]\ncommand = "load-context"');
  assert(f.inspect().safe);
  f.write(join(f.root, '.codex/hooks.json'), hooks('node tools/context.mjs --hook'));
  blocked(f, 'project hooks');
  f.write(join(f.root, '.codex/hooks.json'), {});
  f.write(join(f.root, '.codex/config.toml'), '[[hooks.SessionStart]]\n[[hooks.SessionStart.hooks]]\ncommand = "load-context"');
  blocked(f, 'project config.toml');
  f.write(join(f.root, '.codex/config.toml'), '');
  f.write(join(f.base, 'config.toml'), '[hooks]\nSessionStart = [\n{command = "load-context"}\n]');
  blocked(f, 'profile config.toml');
  f.write(join(f.base, 'config.toml'), '[plugins."team-brain@market"]\nenabled = true');
  blocked(f, 'profile config.toml');
  f.write(join(f.base, 'config.toml'), '[plugins."team-brain@market"]\nenabled = false');
  assert(f.inspect().safe);
});

function cli(t) {
  const f = fixture(t);
  const source = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
  const env = { HOME: f.home, PATH: process.env.PATH, CLAUDE_CONFIG_DIR: f.base,
    GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const init = dir => execFileSync('git', ['init', '--template=', '-q', dir], { env });
  init(f.root);
  function run(args, dir = f.root, entry = f.script) {
    return execFileSync(process.execPath, [entry, ...args, '--project', dir, '--agent', 'claude'],
      { cwd: dir, encoding: 'utf8', stdio: 'pipe', env });
  }
  function connect(id, extra = [], dir = f.root) {
    const args = ['setup', '--id', id, '--mode', 'agent-only', ...extra];
    const plan = JSON.parse(run(args, dir, source));
    return JSON.parse(run([...args, '--apply', '--confirm', plan.confirm], dir, source));
  }
  const hook = (command, dir, host, subagent = false, settings = join(host, '.claude')) => execFileSync('/bin/sh', ['-c', command], {
    cwd: dir, encoding: 'utf8', env: { PATH: env.PATH, HOME: host, CLAUDE_CONFIG_DIR: settings },
    input: JSON.stringify({ hook_event_name: subagent ? 'SubagentStart' : 'SessionStart', source: 'startup',
      cwd: dir, agent_type: 'general-purpose' }),
  });
  return { ...f, init, run, connect, hook };
}

test('manual delivery refuses previous Tactpin hooks that might still read the shared registry', t => {
  const f = cli(t);
  const script = join(dirname(dirname(f.script)), 'older', 'cli.mjs');
  const old = JSON.stringify(hooks(hookCommand(script, 'claude')));
  f.write(f.profile, old);
  assert.throws(() => f.connect('shop', ['--delivery', 'manual']), /[Dd]isconnect.*Tactpin/);
  assert(!existsSync(join(f.home, '.tactpin')));
  assert(!existsSync(f.script));
  assert.equal(readFileSync(f.profile, 'utf8'), old);
});

test('manual delivery with an existing provider installs and disconnects without editing profile hooks', t => {
  const f = cli(t);
  const before = JSON.stringify({ enabledPlugins: { 'project-memory@example': true } });
  f.write(f.profile, before);
  assert.throws(() => f.connect('shop'), /--delivery manual/);
  assert(!existsSync(join(f.home, '.tactpin')));
  assert(!existsSync(f.script));
  const receipt = f.connect('shop', ['--delivery', 'manual']);
  assert.equal(receipt.settingsChanged, false);
  assert.equal(receipt.command, null);
  assert.equal(receipt.delivery, 'manual');
  assert.equal(JSON.parse(f.run(['context'])).id, 'shop');
  const diagnosis = JSON.parse(f.run(['doctor']));
  assert.equal(diagnosis.delivery, 'manual');
  assert.equal(diagnosis.routing.safe, false);
  assert.equal(diagnosis.routing.staleTactpin, false);
  assert.equal(diagnosis.host.state, 'manual');
  assert.equal(diagnosis.unrelatedBytes, null);
  assert.equal(readFileSync(f.profile, 'utf8'), before);
  assert(!existsSync(f.personal));
  f.run(['disconnect', '--apply']);
  assert.equal(readFileSync(f.profile, 'utf8'), before);
  assert.throws(() => f.run(['context']));
});

test('the installed local command rechecks caller plugins on session and child startup', t => {
  const f = cli(t);
  const host = join(f.home, 'different host');
  const profile = join(host, '.claude/settings.json');
  const receipt = f.connect('shop', ['--local']);
  assert.equal(receipt.command, adapterCommand({ ...f.opts, local: true }));
  const invoke = child => f.hook(receipt.command, f.root, host, child);
  for (const child of [false, true]) assert.match(invoke(child), /Project preferences \[shop\]/);
  f.write(profile, { enabledPlugins: { 'team-brain@market': true } });
  for (const child of [false, true]) assert.equal(invoke(child), '');
  f.write(profile, { enabledPlugins: { 'team-brain@market': false } });
  assert.match(invoke(false), /Project preferences \[shop\]/);
  f.write(f.project, hooks('load-context'));
  assert.equal(invoke(false), '');
  assert.throws(() => f.run(['doctor', '--local']), error => {
    assert.equal(error.status, 2);
    const diagnostic = JSON.parse(error.stdout);
    assert.equal(diagnostic.delivery, 'blocked');
    assert.equal(diagnostic.configured, false);
    assert.equal(diagnostic.routing.safe, false);
    assert.match(diagnostic.next, /--delivery manual/);
    return true;
  });
  assert.equal(JSON.parse(f.run(['context'])).id, 'shop');
  f.run(['disconnect', '--local', '--apply']);
  assert.deepEqual(JSON.parse(readFileSync(f.project, 'utf8')), hooks('load-context'));
});

test('a shared profile hook stays silent for a manual project and survives that project disconnecting', t => {
  const f = cli(t);
  const second = join(f.home, 'second');
  f.init(second);
  f.write(f.project, hooks('load-context'));
  f.connect('shop', ['--delivery', 'manual']);
  const receipt = f.connect('desk', [], second);
  assert.equal(receipt.command, adapterCommand(f.opts));
  const input = dir => f.hook(receipt.command, dir, f.home, false, f.base);
  rmSync(f.project);
  assert.equal(input(f.root), '');
  assert.match(input(second), /Project preferences \[desk\]/);
  const profile = readFileSync(f.profile, 'utf8');
  f.run(['disconnect', '--apply']);
  assert.equal(readFileSync(f.profile, 'utf8'), profile);
  assert.match(input(second), /Project preferences \[desk\]/);
});
