import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { diagnoseLink, hookWork, linkStatus, planLink } from '../src/connectors.mjs';

const read = path => readFileSync(path, 'utf8');
const json = path => JSON.parse(read(path));
const settings = path => join(path, 'settings.json');
const conflict = { hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'node load-context.mjs' }] }] } };
function write(path, value) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value), { mode: 0o600 });
}

function fixture(t) {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'route 8 '));
  const saved = process.env.HOME;
  process.env.HOME = home;
  t.after(() => {
    if (saved === undefined) delete process.env.HOME;
    else process.env.HOME = saved;
    rmSync(home, { force: true, recursive: true });
  });
  const path = join(home, '.claude');
  const env = { HOME: home, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { env, stdio: 'pipe' });
  const repo = name => {
    const dir = join(home, name);
    mkdirSync(dir, { mode: 0o700 });
    git(dir, 'init', '-q');
    git(dir, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'initial', '--allow-empty');
    return dir;
  };
  const one = repo('shop'), two = repo('calendar'), tree = join(home, 'tree');
  git(one, 'worktree', 'add', '-q', '--detach', tree, 'HEAD');
  const request = {
    id: 'host', host: 'claude', path, delivery: 'hook', mode: 'agent', roles: ['read'],
    works: ['orders', 'events'], projects: [one, two],
    projectWorks: { [one]: 'orders', [two]: 'events' }, linkedWorktrees: true,
  };
  const setup = changes => {
    const runtime = join(home, 'placeholder.mjs');
    write(runtime, '// test fixture');
    const opts = {
      home, env, runtime, state: { connections: [] }, root: join(home, 'Tactpin'),
      input: { ...request, generation: 'one', ...changes },
    };
    planLink(opts).apply();
    const select = cwd => hookWork({ ...opts, event: { cwd, hook_event_name: 'SessionStart', source: 'startup' } });
    return { opts, select };
  };
  return { home, path, env, one, two, tree, request, setup };
}

test('an unrelated conflict, move or replacement does not disable a healthy root or its linked checkout', t => {
  const { one, two, tree, setup } = fixture(t);
  const { opts, select } = setup();
  const child = join(tree, 'src');
  mkdirSync(child);
  const assertIsolated = reason => {
    assert.equal(select(one), 'orders');
    assert.equal(select(child), 'orders');
    assert.equal(select(two), null);
    assert.equal(linkStatus(opts), 'partial');
    assert.equal(linkStatus({ ...opts, work: 'orders' }), 'installed');
    assert.equal(linkStatus({ ...opts, work: 'events' }), 'unavailable');
    assert.equal(linkStatus({ ...opts, work: 'unknown' }), 'unavailable');
    const diagnosis = diagnoseLink({ ...opts, cwd: child });
    assert.equal(diagnosis.routes[1].reason, reason);
    assert.deepEqual(diagnosis.checkout, { cwd: child, project: one, work: 'orders', status: 'installed' });
    assert(!JSON.stringify(diagnosis).includes('load-context'));
  };
  const local = join(two, '.claude/settings.local.json');
  write(local, conflict);
  assertIsolated('hook-conflict');
  write(local, '{');
  assertIsolated('settings-unreadable');
  rmSync(local);
  renameSync(two, two + '-saved');
  assertIsolated('project-missing-or-unsafe');
  mkdirSync(two);
  assertIsolated('project-changed');
  rmSync(two, { recursive: true });
  renameSync(two + '-saved', two);
  assert.equal(linkStatus(opts), 'installed');
  assert.equal(select(two), 'events');
});

test('a worktree-only conflict is visible to a checkout probe and does not block its parent', t => {
  const { one, two, tree, setup } = fixture(t);
  const { opts, select } = setup();
  const cwd = join(tree, 'packages/checkout');
  mkdirSync(cwd, { recursive: true });
  write(join(tree, 'packages/.claude/settings.json'), conflict);
  assert.equal(select(cwd), null);
  assert.equal(select(tree), 'orders');
  assert.equal(select(one), 'orders');
  assert.equal(select(two), 'events');
  const report = diagnoseLink({ ...opts, cwd });
  assert.equal(report.status, 'installed');
  assert.deepEqual(report.checkout, { cwd, project: one, work: 'orders', status: 'unavailable', reason: 'hook-conflict' });
  write(join(one, '.claude/settings.local.json'), conflict);
  assert.equal(select(tree), null);
  assert.equal(select(two), 'events');
});

test('independent directories with the same work do not share their local failures', t => {
  const { one, two, setup } = fixture(t);
  const { opts, select } = setup({ linkedWorktrees: false, projectWorks: undefined, works: ['orders'] });
  write(join(two, '.claude/settings.json'), conflict);
  assert.equal(linkStatus(opts), 'partial');
  assert.equal(linkStatus({ ...opts, work: 'orders' }), 'installed');
  assert.equal(select(one), 'orders');
  assert.equal(select(two), null);
});

test('profile-level hook damage blocks every route and never writes settings during diagnosis', t => {
  const { path, one, two, setup } = fixture(t);
  const { opts, select } = setup();
  const file = settings(path);
  const ideal = json(file);
  const variants = [{}, { hooks: { SessionStart: ideal.hooks.SessionStart } }, structuredClone(ideal)];
  variants.at(-1).hooks.SessionStart[0].hooks[0].command += ' --changed';
  for (const variant of variants) {
    write(file, variant);
    const check = diagnoseLink({ ...opts, cwd: one });
    assert(check.routes.every(r => r.status !== 'installed'));
    assert(check.checkout.reason);
    assert.equal(select(one), null);
    assert.equal(select(two), null);
    assert.deepEqual(json(file), variant);
  }
  write(file, ideal);
  assert.equal(select(one), 'orders');
});

test('shared dispatcher is an explicit hook-only choice', t => {
  const { setup, path } = fixture(t);
  assert.throws(() => setup({ sharedLauncher: 'true' }), /sharedLauncher/);
  assert.throws(() => setup({ delivery: 'manual', sharedLauncher: true }), /hook delivery/);
  assert.throws(() => setup({ sharedLauncher: true }), /versioned runtime/);
  assert(!existsSync(path));
});

async function installed(t) {
  const { command } = await import('../src/engine.mjs');
  const f = fixture(t);
  const run = (action, data = {}) => command(f.home, action, data);
  const apply = (action, data) => {
    const p = run(action, data);
    assert(p.preview && p.confirm);
    return run(action, { ...data, confirm: p.confirm });
  };
  const owner = apply('start', { work: 'orders', title: 'Orders', host: 'local', id: 'owner' });
  apply('work', { work: 'events', title: 'Events' });
  for (const [work, text] of [['orders', 'Look for missing packages'], ['events', 'Pick the opening time']]) {
    const draft = run('propose', { work, text, topic: 'First task' });
    apply('resolve', { work, question: draft.question, proposal: draft.proposal, choice: 'always' });
  }
  const fire = (path, cwd, cmd, extra = {}) => {
    const result = execFileSync('/bin/sh', ['-c', cmd], {
      env: { ...f.env, CLAUDE_CONFIG_DIR: path }, cwd, encoding: 'utf8',
      input: JSON.stringify({ cwd, hook_event_name: 'SessionStart', source: 'startup', ...extra }),
    });
    return JSON.parse(result || '{}').hookSpecificOutput?.additionalContext;
  };
  return { ...f, apply, run, fire, runtime: owner.runtime };
}

test('one root conflict leaves context, health, and delegation working for another registered work', async t => {
  const { run, apply, request, two, one, tree, fire, path, runtime, env } = await installed(t);
  const { connection, link } = apply('connect', request);
  const auth = { by: connection.id, generation: connection.generation };
  const healthy = { work: 'orders', ...auth }, affected = { work: 'events', ...auth };
  write(join(two, '.claude/settings.json'), conflict);
  assert.match(fire(path, one, link.command), /Look for missing packages/);
  assert.match(fire(path, tree, link.command), /Look for missing packages/);
  const blocked = fire(path, two, link.command);
  assert.match(blocked, /Stop.*hook-conflict/);
  assert.doesNotMatch(blocked, /Look for missing packages|Pick the opening time/);
  const context = (cwd, input) => JSON.parse(execFileSync(process.execPath, [runtime, 'context'], {
    cwd, input: JSON.stringify(input), env: { ...env, CLAUDE_CONFIG_DIR: path },
    stdio: 'pipe', encoding: 'utf8',
  }));
  assert.match(context(one, healthy).text, /Look for missing packages/);
  assert.throws(() => context(two, affected));
  assert.throws(() => context(two, healthy));
  const probe = run('probe', { id: connection.id, cwd: two });
  assert.equal(probe.checkout.status, 'unavailable');
  assert.equal(probe.checkout.reason, 'hook-conflict');
  assert.equal(probe.routes[0].status, 'installed');
  assert(!JSON.stringify(probe).includes('Look for missing packages'));
  assert.equal(run('health', { work: 'orders' }).connections.find(c => c.id === connection.id).link, 'installed');
  assert.equal(run('health', { work: 'events' }).connections.find(c => c.id === connection.id).link, 'unavailable');
  const delegate = work => run('delegate', { work, to: connection.id, task: 'Choose a first step.' });
  assert.match(delegate('orders').prompt, /Look for missing packages/);
  assert.throws(() => delegate('events'));
  assert.equal(run('status').connections.find(c => c.id === connection.id).status, 'partial');
});

test('a synced launcher selects only its enrolled profile and remains dormant without a matching local grant', async t => {
  const { path, tree, two, home, apply, run, fire, request, runtime } = await installed(t);
  const defaults = apply('connect', { ...request, sharedLauncher: true });
  const command = defaults.link.command;
  assert(command.includes(join(dirname(runtime), 'dispatch.mjs')));
  assert(!command.includes(defaults.connection.generation));
  assert.match(fire(path, tree, command), /Look for missing packages/);

  const account = join(home, 'managed-profile');
  const original = { theme: 'dark', hooks: json(settings(path)).hooks };
  write(settings(account), original);
  // Copying a settings file alone does not grant this profile any project.
  assert.equal(fire(account, tree, command), undefined);
  const scoped = {
    id: 'managed', path: account, host: 'claude', works: ['events'], delivery: 'hook',
    sharedLauncher: true, projects: [two], linkedWorktrees: true, roles: ['read'],
  };
  const attached = apply('connect', scoped);
  assert.equal(attached.link.settingsAction, 'reuse');
  assert.equal(attached.link.command, command);
  assert.equal(json(settings(account)).hooks.SessionStart.length, 1);
  assert.throws(() => run('connect', { ...scoped, id: 'duplicate' }));
  assert.equal(fire(account, tree, command), undefined);
  assert.match(fire(account, two, command), /Pick the opening time/);
  assert.match(fire(account, two, command, { hook_event_name: 'SubagentStart', agent_type: 'claude' }), /Pick the opening time/);
  // Simulate replacing the entire hooks key after a default-profile Stop hook change.
  const updated = { ...original, hooks: { ...json(settings(path)).hooks, Stop: [{ hooks: [{ type: 'command', command: 'echo ok' }] }] } };
  write(settings(account), updated);
  assert.match(fire(account, two, command), /Pick the opening time/);
  assert.equal(fire(account, tree, command), undefined);
  const off = apply('disconnect', { id: 'managed' });
  assert.equal(off.link.settingsAction, 'preserve');
  assert.deepEqual(json(settings(account)), updated);
  assert(!existsSync(attached.link.file));
  assert.equal(fire(account, two, command), undefined);
  assert.match(fire(path, tree, command), /Look for missing packages/);
});

test('withdrawing the default account leaves its shared command available to synced siblings', async t => {
  const { home, path, request, apply, fire, one, runtime, run } = await installed(t);
  const first = apply('connect', { ...request, sharedLauncher: true });
  const account = join(home, 'account-copy');
  const next = apply('connect', { ...request, sharedLauncher: true, id: 'managed', path: account });
  assert.equal(first.link.command, next.link.command);
  const remove = apply('disconnect', { id: request.id });
  assert.equal(remove.link.settingsAction, 'preserve');
  assert.equal(fire(path, one, first.link.command), undefined);
  write(settings(account), json(settings(path)));
  assert.match(fire(account, one, first.link.command), /Look for missing packages/);
  const local = read(next.link.file);
  write(next.link.file, 'changed');
  assert.match(fire(account, one, first.link.command), /Stop.*connection-unavailable/);
  write(next.link.file, local);
  const dispatcher = join(dirname(runtime), 'dispatch.mjs');
  const body = read(dispatcher);
  write(dispatcher, body + '\n// local edit');
  assert.equal(run('status').connections.find(c => c.id === 'managed').status, 'unavailable');
  write(dispatcher, body);
  assert.match(fire(account, one, first.link.command), /Look for missing packages/);
  write(settings(account), {});
  assert.equal(run('status').connections.find(c => c.id === 'managed').status, 'missing');
  assert.match(fire(account, one, first.link.command), /Stop.*hook-missing/);
  assert.deepEqual(json(settings(account)), {});
});

test('installed MCP binds a shared launcher to the actual account and checkout on every call', async t => {
  const { home, request, tree, two, one, apply, runtime, env } = await installed(t);
  const path = join(home, 'managed');
  const { connection: c } = apply('connect', { ...request, path, sharedLauncher: true, roles: ['read', 'propose'] });
  const messages = [
    { id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
    { method: 'notifications/initialized' },
    ...['orders', 'events'].map((work, n) => ({ id: n + 2, method: 'tools/call', params: {
      name: 'tactpin_context', arguments: { work },
    } })),
  ];
  const requestBody = messages.map(m => JSON.stringify({ jsonrpc: '2.0', ...m })).join('\n') + '\n';
  const fetch = (cwd, selected = path) => {
    const lines = execFileSync(process.execPath, [runtime, 'mcp', c.id, c.generation], {
      cwd, encoding: 'utf8', input: requestBody, env: { ...env, CLAUDE_CONFIG_DIR: selected },
    });
    const results = lines.trim().split('\n').slice(1).map(line => JSON.parse(line).result);
    return results.map(r => r.isError ? null : JSON.parse(r.content[0].text).work);
  };
  assert.deepEqual(fetch(one), ['orders', null]);
  assert.deepEqual(fetch(tree), ['orders', null]);
  assert.deepEqual(fetch(two), [null, 'events']);
  assert.deepEqual(fetch(home), [null, null]);
  assert.deepEqual(fetch(one, join(home, '.claude')), [null, null]);
  assert.deepEqual(fetch(one, path + '/../managed'), [null, null]);
  write(join(two, '.claude/settings.json'), conflict);
  assert.deepEqual(fetch(two), [null, null]);
  assert.deepEqual(fetch(tree), ['orders', null]);
});

test('Claude profile disablement and local override apply to the effective project only', t => {
  const { path, one, two, setup } = fixture(t);
  const { opts, select } = setup();
  write(settings(path), { ...json(settings(path)), disableAllHooks: true });
  assert.equal(select(one), null);
  assert.equal(select(two), null);
  assert.equal(diagnoseLink(opts).reason, 'hooks-disabled');
  write(join(one, '.claude/settings.json'), { disableAllHooks: false });
  assert.equal(select(one), 'orders');
  assert.equal(select(two), null);
  const check = diagnoseLink({ ...opts, cwd: one });
  assert.equal(check.status, 'partial');
  assert.equal(check.checkout.status, 'installed');
  assert.equal(check.routes[1].reason, 'hooks-disabled');
  write(join(one, '.claude/settings.local.json'), { disableAllHooks: true });
  assert.equal(select(one), null);
  assert.equal(linkStatus(opts), 'unavailable');
});

test('generated guidance handles omissions, task evidence and retries using a stable memo request ID', async t => {
  const { apply, home, env, run } = await installed(t);
  const bot = join(home, 'bot');
  write(join(bot, 'SOUL.md'), 'Test fixture');
  const { link } = apply('connect', {
    id: 'assistant', mode: 'existing-bot', host: 'claude', path: bot, works: ['orders'],
    invocation: 'direct', roles: ['read', 'propose'],
  });
  const guide = read(link.file);
  assert.match(guide, /omissions.*full context/);
  assert.match(guide, /Stop on blocked context/);
  assert.match(guide, /"@live".*live ID/);
  assert.match(guide, /retry the identical request with the same requestId/);
  const sample = guide.split('\n').find(line => line.endsWith(' capture'));
  assert(sample.includes('"requestId":"UNIQUE_REQUEST_ID"'));
  const capture = () => JSON.parse(execFileSync('/bin/sh', ['-c', sample.replace('UNIQUE_REQUEST_ID', 'memo-8')], {
    env, cwd: bot, encoding: 'utf8',
  }));
  const first = capture();
  const retry = capture();
  assert.equal(first.duplicate, false);
  assert.equal(retry.duplicate, true);
  assert.equal(first.memo, retry.memo);
  assert.equal(run('weekly', { work: 'orders' }).counts.total, 1);
});
