import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync,
  renameSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { hookWork, linkStatus, planLink } from '../src/connectors.mjs';
import { inspectRouting } from '../src/routing.mjs';

const read = file => readFileSync(file, 'utf8');
function write(file, data) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data), { mode: 0o600 });
}

function fixture(t) {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'route 7 '));
  const original = process.env.HOME;
  process.env.HOME = home;
  t.after(() => {
    if (original === undefined) delete process.env.HOME;
    else process.env.HOME = original;
    rmSync(home, { recursive: true, force: true });
  });
  const path = join(home, '.claude');
  const env = { HOME: home, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { env, stdio: 'pipe' });
  function repo(name) {
    const dir = join(home, name);
    mkdirSync(dir, { recursive: true });
    git(dir, 'init', '-q');
    git(dir, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'init', '--allow-empty');
    git(dir, 'remote', 'add', 'origin', 'https://example.invalid/shop.git');
    return dir;
  }
  const one = repo('shop'), two = repo('calendar');
  const runtime = join(home, 'placeholder.mjs');
  write(runtime, '');
  const options = (overrides = {}) => ({
    home, runtime, root: join(home, 'Tactpin'), env, state: { connections: [] },
    input: { id: 'reader', host: 'claude', delivery: 'hook', mode: 'agent', generation: 'g1',
      roles: ['read'], path, works: ['orders', 'events'], projects: [one, two],
      projectWorks: { [one]: 'orders', [two]: 'events' }, ...overrides },
  });
  const linked = (project, dir) => {
    git(project, 'worktree', 'add', '-q', '--detach', dir, 'HEAD');
    return dir;
  };
  const work = (opts, cwd, extra = {}) => hookWork({
    ...opts, event: { cwd, hook_event_name: 'SessionStart', source: 'startup', ...extra },
  });
  return { home, path, env, git, repo, one, two, options, linked, work };
}

function shared(f) {
  const cache = join(f.path, 'plugins');
  const index = join(cache, 'installed_plugins.json');
  const paths = [f.path, ...['blue', 'green', 'gray'].map(id =>
    join(f.home, 'Library/Application Support/orca/claude-profiles', id, 'home'))];
  mkdirSync(cache, { recursive: true, mode: 0o700 });
  for (const path of paths.slice(1)) {
    mkdirSync(path, { recursive: true, mode: 0o700 });
    symlinkSync(cache, join(path, 'plugins'));
  }
  const rows = {};
  for (const [n, name] of ['design', 'review', 'team-brain'].entries()) {
    const installPath = join(paths[n + 1], 'plugins/cache/store', name, '1');
    write(join(installPath, '.claude-plugin/plugin.json'), { name });
    rows[name + '@store'] = [{ installPath }];
  }
  write(index, { plugins: rows });
  const settings = { theme: 'light', enabledPlugins: {
    'design@store': true, 'review@store': true, 'team-brain@store': false,
  } };
  for (const path of paths) write(join(path, 'settings.json'), settings);
  const inspect = (path, roots) => inspectRouting({
    home: f.home, root: f.one, profile: join(path, 'settings.json'), agent: 'claude', pluginRoots: roots,
  });
  return { cache, index, settings, paths, rows, inspect };
}

test('shared caches require explicit trust and preserve provider detection across four profiles', t => {
  const f = fixture(t);
  const { paths, settings, cache, inspect, rows } = shared(f);
  for (const path of paths) {
    assert.equal(inspect(path).safe, false);
    assert.equal(inspect(path, [cache]).safe, true);
    const profile = join(path, 'settings.json');
    write(profile, { enabledPlugins: { ...settings.enabledPlugins, 'team-brain@store': true } });
    assert.match(inspect(path, [cache]).message, /Another startup hook/);
    write(profile, settings);
  }
  const root = rows['design@store'][0].installPath;
  write(join(root, '.claude-plugin/plugin.json'), { hooks: ['extra.json'] });
  write(join(root, 'extra.json'), { SessionStart: [{ hooks: [{ type: 'command', command: 'load-context' }] }] });
  for (const path of paths) assert.match(inspect(path, [cache]).message, /Another startup hook/);
});

test('shared cache access never follows nested links, unrelated roots or changed aliases', t => {
  const f = fixture(t);
  const { paths, cache, index, rows, inspect } = shared(f);
  const profile = paths[1], alias = join(profile, 'plugins');
  const ok = () => inspect(profile, [cache]).safe;
  assert(ok());
  const unselected = join(f.home, 'another/plugins');
  mkdirSync(unselected, { recursive: true });
  assert.equal(inspect(profile, [unselected]).safe, false);
  assert.equal(inspect(profile, [alias]).safe, false);
  const outside = join(unselected, 'cache/design/1');
  write(join(outside, '.claude-plugin/plugin.json'), {});
  write(index, { plugins: { 'design@store': [{ installPath: outside }] } });
  assert(!ok());
  write(index, { plugins: rows });
  const dir = rows['design@store'][0].installPath;
  symlinkSync(unselected, join(dir, 'hooks'));
  assert(!ok());
  rmSync(join(dir, 'hooks'));
  chmodSync(dir, 0o777);
  assert(!ok());
  chmodSync(dir, 0o700);
  assert(ok());
  const opts = f.options({ path: profile, pluginRoots: [cache] });
  const preview = planLink(opts);
  renameSync(cache, cache + '-old');
  mkdirSync(cache);
  assert.throws(() => preview.apply(), /changed/);
  rmSync(cache, { recursive: true });
  renameSync(cache + '-old', cache);
  planLink(opts).apply();
  assert.equal(linkStatus(opts), 'installed');
  rmSync(alias);
  assert.equal(linkStatus(opts), 'unavailable');
  symlinkSync(unselected, alias);
  assert.equal(linkStatus(opts), 'unavailable');
  planLink({ ...opts, remove: true }).apply();
  assert(!existsSync(preview.summary.file));
});

test('staged cutover inherits the project override in child folders, stopping if another provider reappears', t => {
  const f = fixture(t);
  const { settings, cache } = shared(f);
  settings.enabledPlugins['team-brain@store'] = true;
  write(join(f.path, 'settings.json'), settings);
  const sub = join(f.one, 'packages/cart');
  mkdirSync(sub, { recursive: true });
  write(join(f.one, '.claude/settings.local.json'), { enabledPlugins: { 'team-brain@store': false } });
  const only = f.options({ pluginRoots: [cache], projects: [f.one], projectWorks: undefined, works: ['orders'] });
  planLink(only).apply();
  assert.equal(f.work(only, sub), 'orders');
  assert.equal(f.work(only, f.two), null);
  write(join(f.one, 'packages/.claude/settings.json'), { enabledPlugins: { 'team-brain@store': true } });
  assert.equal(f.work(only, sub), null);
  assert.equal(f.work(only, f.one), 'orders');
  planLink({ ...only, remove: true }).apply();
  assert.deepEqual(JSON.parse(read(join(f.path, 'settings.json'))), settings);
});

test('incomplete, ambiguous or invalid project routes fail before host edits', t => {
  const f = fixture(t);
  const { one, two } = f;
  const linked = f.linked(one, join(f.home, 'linked'));
  for (const request of [
    { projectWorks: undefined }, { projectWorks: null },
    { projectWorks: { [one]: 'orders', [two]: 'unknown' } },
    { projectWorks: { [one]: 'orders', [two]: 'orders' } },
    { projectWorks: { [one]: 'orders', [two]: 'events', extra: 'events' } },
    { projects: [one, one] }, { linkedWorktrees: 'true' },
    { linkedWorktrees: true, projects: [one, linked], projectWorks: { [one]: 'orders', [linked]: 'events' } },
    { pluginRoots: ['relative'] }, { pluginRoots: [f.home], host: 'codex' },
  ]) assert.throws(() => planLink(f.options(request)), /projectWorks|common Git|plugin roots/);
  assert(!existsSync(f.path));
});

test('linked routing is opt-in and accepts only Git worktrees with reciprocal pointers', t => {
  const f = fixture(t);
  const { one, two, work } = f;
  const main = f.options();
  planLink(main).apply();
  const outside = f.linked(one, join(f.home, 'linked'));
  assert.equal(work(main, outside), null);
  assert.equal(work(main, one, { work: 'events' }), 'orders');
  assert.equal(work(main, two), 'events');
  planLink({ ...main, remove: true }).apply();
  const opts = f.options({ linkedWorktrees: true });
  planLink(opts).apply();
  const inside = f.linked(two, join(two, '.claude/worktrees/fresh'));
  const sub = join(inside, 'src');
  mkdirSync(sub);
  assert.equal(work(opts, outside), 'orders');
  assert.equal(work(opts, sub), 'events');
  assert.equal(work(opts, inside, { hook_event_name: 'SubagentStart', agent_type: 'general-purpose' }), 'events');
  assert.equal(work(opts, inside, { hook_event_name: 'SubagentStart', agent_type: 'Explore' }), null);
  const competing = join(inside, '.claude/settings.local.json');
  write(competing, { enabledPlugins: { 'team-brain@store': true } });
  assert.equal(work(opts, sub), null);
  assert.equal(work(opts, two), 'events');
  rmSync(competing);
  assert.equal(work(opts, sub), 'events');
  const same = f.repo('unrelated/shop');
  assert.equal(work(opts, same), null);
  const nested = f.repo('shop/vendor');
  assert.equal(work(opts, nested), null);
  const fake = join(f.home, 'copied');
  write(join(fake, '.git'), read(join(outside, '.git')));
  assert.equal(work(opts, fake), null);
  const pointer = join(inside, '.git');
  const old = read(pointer);
  write(pointer, read(join(outside, '.git')));
  assert.equal(work(opts, inside), null);
  write(pointer, old);
  assert.equal(work(opts, inside), 'events');
  renameSync(join(one, '.git'), join(one, '.git-prior'));
  mkdirSync(join(one, '.git'));
  assert.equal(work(opts, outside), null);
});

test('installed runtime delivers one project-specific revision, respects later conflicts, then detaches cleanly', async t => {
  const { command } = await import('../src/engine.mjs');
  const f = fixture(t);
  const { paths, cache, settings } = shared(f);
  const path = paths[1];
  const ask = (action, payload) => command(f.home, action, payload);
  const apply = (action, payload) => ask(action, { ...payload, confirm: ask(action, payload).confirm });
  apply('start', { work: 'orders', title: 'Shop' });
  apply('work', { work: 'events', title: 'Calendar' });
  for (const [work, text] of [['orders', 'Show paid orders'], ['events', 'Start with today']]) {
    const proposal = ask('propose', { work, topic: 'First', text });
    apply('resolve', { work, ...proposal, choice: 'always' });
  }
  const { input } = f.options({ path, linkedWorktrees: true, pluginRoots: [cache] });
  delete input.generation;
  const result = apply('connect', input);
  assert.deepEqual(result.link.routes, [{ project: f.one, work: 'orders' }, { project: f.two, work: 'events' }]);
  assert(result.link.linkedWorktrees);
  assert.deepEqual(result.link.pluginRoots, [cache]);
  const config = JSON.parse(read(result.link.settings));
  assert.equal(config.hooks.SessionStart.length, 1);
  const call = cwd => JSON.parse(execFileSync('/bin/sh', ['-c', config.hooks.SessionStart[0].hooks[0].command], {
    cwd, input: JSON.stringify({ cwd, hook_event_name: 'SessionStart', source: 'startup' }),
    env: { ...f.env, CLAUDE_CONFIG_DIR: path }, encoding: 'utf8',
  })).hookSpecificOutput?.additionalContext;
  const linked = f.linked(f.one, join(f.home, 'on demand'));
  const orders = call(f.one);
  assert.match(orders, /Show paid orders/);
  assert.doesNotMatch(orders, /Start with today/);
  assert.equal(call(linked), orders);
  assert.match(call(f.two), /Start with today/);
  assert.equal(call(f.home), undefined);
  config.enabledPlugins['team-brain@store'] = true;
  write(result.link.settings, config);
  const warning = call(f.two);
  assert.match(warning, /Stop.*hook-conflict/);
  assert.doesNotMatch(warning, /Show paid orders|Start with today|team-brain/);
  apply('disconnect', { id: input.id });
  assert.deepEqual(JSON.parse(read(result.link.settings)), { ...settings, enabledPlugins: config.enabledPlugins });
  assert(!existsSync(result.link.file));
});

test('disconnect restores compact profile bytes, and oversized maps always have a scoped retrieval notice', async t => {
  const f = fixture(t);
  const { command, hook } = await import('../src/engine.mjs');
  const apply = (action, input) => command(f.home, action, {
    ...input, confirm: command(f.home, action, input).confirm,
  });
  const original = '{"theme":"dark"}';
  const file = join(f.path, 'settings.json');
  write(file, original);
  const { connection } = apply('start', {
    id: 'start', host: 'claude', path: f.path, delivery: 'hook',
    projects: [f.one], work: 'example', title: 'Notes',
  });
  const p = command(f.home, 'propose', { work: 'example', topic: 'length', text: '길이'.repeat(1100) });
  apply('resolve', { work: 'example', question: p.question, proposal: p.proposal, choice: 'always' });
  const oldProfile = process.env.CLAUDE_CONFIG_DIR;
  try {
    process.env.CLAUDE_CONFIG_DIR = f.path;
    const result = hook(f.home, connection.id, connection.generation, {
      cwd: f.one, hook_event_name: 'SessionStart', source: 'startup',
    }).hookSpecificOutput.additionalContext;
    assert.match(result, /context for work "example"/);
    assert(!result.includes('길이'));
    assert(Buffer.byteLength(result) <= 3000);
    apply('disconnect', { id: 'start' });
    assert.equal(read(file), original);
  } finally {
    if (oldProfile === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = oldProfile;
  }
});
