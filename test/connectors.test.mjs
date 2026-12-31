import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync,
  renameSync, rmSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { hookWork, linkStatus, planLink } from '../src/connectors.mjs';

const read = file => readFileSync(file, 'utf8');
function fixture(t) {
  const home = mkdtempSync(join(realpathSync(tmpdir()), "links ' $HOME "));
  t.after(() => rmSync(home, { force: true, recursive: true }));
  const root = join(home, 'Tactpin');
  const runtime = join(home, '.local/share/tactpin/releases/current/tactpin.mjs');
  mkdirSync(dirname(runtime), { recursive: true });
  writeFileSync(runtime, 'import { readFileSync } from "node:fs"; console.log(JSON.stringify([process.env.HOME, process.argv.slice(2), JSON.parse(readFileSync(0, "utf8"))]))');
  const state = { connections: [] };
  const connect = (changes = {}) => {
    const input = { id: 'first', host: 'claude', mode: 'agent', delivery: 'skill', generation: 'g1',
      path: join(home, '.claude'), works: ['weekly'], roles: ['read', 'propose', 'delegate', 'verify', 'notify'], ...changes };
    return { home, root, runtime, state, input };
  };
  return { home, root, runtime, connect };
}

test('two bots on the same host have independent lifecycles and scoped, executable skill instructions', t => {
  const { home, connect } = fixture(t);
  const bots = ['desk', 'field'].map(id => {
    const path = join(home, id);
    mkdirSync(path);
    writeFileSync(join(path, 'SOUL.md'), 'private role');
    return connect({ mode: 'existing-bot', id, path });
  });
  const files = bots.map(opts => {
    const plan = planLink(opts);
    assert.deepEqual(plan.summary, planLink(opts).summary);
    assert.deepEqual(readdirSync(opts.input.path), ['SOUL.md']);
    plan.apply();
    const file = plan.summary.file;
    assert.equal(statSync(file).mode & 0o777, 0o600);
    const text = read(file);
    assert(!text.includes('private role'));
    const commands = text.split('\n').filter(x => x.startsWith('    printf'));
    const actions = commands.map(line => {
      const result = spawnSync('/bin/sh', ['-c', line], {
        cwd: home, env: { HOME: '/', PATH: dirname(process.execPath) }, encoding: 'utf8',
      });
      assert.equal(result.status, 0, result.stderr);
      const [installedHome, [action], payload] = JSON.parse(result.stdout);
      assert.equal(installedHome, home);
      assert.equal(payload.work, 'weekly');
      assert.equal(payload.generation, 'g1');
      assert.equal(payload.by, opts.input.id);
      return action;
    });
    assert.deepEqual(actions, ['context', 'ack', 'sources', 'health', 'delegate', 'verify', 'propose', 'capture', 'questions', 'claim', 'delivered']);
    assert.equal(linkStatus(opts), 'installed');
    return file;
  });
  const rollback = planLink({ ...bots[0], remove: true }).apply();
  assert.deepEqual(bots.map(linkStatus), ['missing', 'installed']);
  assert.deepEqual(readdirSync(bots[0].input.path), ['SOUL.md']);
  rollback();
  assert.deepEqual(bots.map(linkStatus), ['installed', 'installed']);
  writeFileSync(files[0], 'user edit');
  assert.equal(linkStatus(bots[0]), 'edited');
  const edited = planLink({ ...bots[0], remove: true });
  assert.equal(edited.summary.action, 'preserve');
  edited.apply();
  assert.equal(read(files[0]), 'user edit');
  assert.equal(read(join(home, 'desk/SOUL.md')), 'private role');
  assert.equal(linkStatus(bots[1]), 'installed');
});

test('new bot starts with role files, is reversible, and disconnect preserves user work', t => {
  const { connect } = fixture(t);
  const opts = connect({ mode: 'new-bot', path: undefined });
  const first = planLink(opts);
  const dir = first.summary.path;
  assert(!existsSync(dir));
  const undo = first.apply();
  assert.equal(linkStatus(opts), 'installed');
  assert.equal(readdirSync(dir).length, 4);
  undo();
  assert(!existsSync(dir));
  assert(!opts.input.anchor);
  planLink(opts).apply();
  writeFileSync(join(dir, 'SOUL.md'), 'custom role');
  assert.throws(() => planLink(opts), /already exists|empty folder/);
  planLink({ ...opts, remove: true }).apply();
  assert.equal(read(join(dir, 'SOUL.md')), 'custom role');
  assert(!existsSync(first.summary.file));
});

test('disconnect never prunes an existing skills root or other files added later', t => {
  const { home, connect } = fixture(t);
  const shared = join(home, '.codex', 'skills');
  mkdirSync(shared, { recursive: true });
  const opts = connect({ host: 'codex', path: dirname(shared) });
  planLink(opts).apply();
  planLink({ ...opts, remove: true }).apply();
  assert.deepEqual(readdirSync(shared), []);
  const next = planLink(opts);
  next.apply();
  const custom = join(dirname(next.summary.file), 'personal.md');
  writeFileSync(custom, 'keep');
  planLink({ ...opts, remove: true }).apply();
  assert.equal(read(custom), 'keep');
});

test('manual connections never write, scoped skills omit unavailable roles and protect later edits', t => {
  const { home, connect } = fixture(t);
  const manual = connect({ delivery: 'manual', host: 'another', path: undefined });
  const before = readdirSync(home);
  planLink(manual).apply();
  assert.equal(linkStatus(manual), 'manual');
  assert.deepEqual(readdirSync(home), before);
  const opts = connect({ host: 'codex', path: join(home, '.codex'), roles: ['read'] });
  const skill = planLink(opts);
  const undo = skill.apply();
  assert.doesNotMatch(read(skill.summary.file), / delegate$/m);
  writeFileSync(skill.summary.file, 'owner wrote this');
  undo();
  assert.equal(read(skill.summary.file), 'owner wrote this');
});

test('stale plans, path aliases, replaced directories and unrelated files never get adopted', t => {
  const { home, root, connect } = fixture(t);
  const opts = connect();
  const { path } = opts.input;
  assert.throws(() => planLink(connect({ path: root })), /separate/);
  assert.throws(() => planLink(connect({ path: join(home, '.tactpin') })), /separate/);
  assert.throws(() => planLink(connect({ path: home + '/a/../b' })), /absolute/);
  assert.throws(() => planLink(connect({ id: '../unsafe' })), /identifier/);
  assert.throws(() => planLink(connect({ generation: 'unsafe;echo' })), /identifier/);
  assert.throws(() => planLink(connect({ mode: 'existing-bot' })), /existing bot/);
  const earlier = planLink(opts);
  mkdirSync(path);
  assert.throws(() => earlier.apply(), /changed/);
  mkdirSync(join(path, '.git'));
  assert.throws(() => planLink(opts), /Git/);
  rmSync(join(path, '.git'), { recursive: true });
  symlinkSync(home, join(path, 'skills'));
  assert.throws(() => planLink(opts), /unlinked/);
  rmSync(join(path, 'skills'));
  const file = earlier.summary.file;
  mkdirSync(dirname(file), { recursive: true });
  const other = join(home, 'unrelated');
  writeFileSync(other, 'keep');
  linkSync(other, file);
  assert.throws(() => planLink(opts), /unlinked/);
  rmSync(file);
  planLink(opts).apply();
  const original = read(file);
  renameSync(path, path + '-old');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, original);
  assert.equal(linkStatus(opts), 'unavailable');
  const revoke = planLink({ ...opts, remove: true });
  assert.equal(revoke.summary.action, 'preserve');
  revoke.apply();
  assert.equal(read(file), original);
});

for (const host of ['claude', 'codex']) {
  test(host + ' startup only accepts the selected profile, project identity, events and unchanged link', t => {
    const { home, connect } = fixture(t);
    const path = join(home, '.' + host);
    const project = join(home, 'cart');
    mkdirSync(join(project, 'lib'), { recursive: true });
    const opts = connect({ host, path, delivery: 'hook', projects: [project] });
    const install = planLink(opts);
    const { settings, file } = install.summary;
    const env = { HOME: home, PATH: dirname(process.execPath) };
    const event = { cwd: project, hook_event_name: 'SessionStart', source: 'startup' };
    const work = (extra = {}) => hookWork({ ...opts, env, event: { ...event, ...extra } });
    assert(!existsSync(path));
    assert.equal(work(), null);
    install.apply();
    assert.equal(work(), 'weekly');
    assert.equal(work({ cwd: join(project, 'lib') }), 'weekly');
    assert.equal(work({ cwd: home }), null);
    assert.equal(work({ source: 'unknown' }), null);
    assert.equal(work({ hook_event_name: 'Stop' }), null);
    assert.equal(work({ hook_event_name: 'SubagentStart', agent_type: 'general-purpose' }),
      host === 'claude' ? 'weekly' : null);
    assert.equal(work({ hook_event_name: 'SubagentStart', agent_type: 'research' }), null);
    assert.equal(hookWork({ ...opts, env: { CLAUDE_CONFIG_DIR: home, CODEX_HOME: home }, event }), null);
    const command = JSON.parse(read(settings)).hooks.SessionStart[0].hooks[0].command;
    const run = spawnSync('/bin/sh', ['-c', command], { cwd: project, env, input: JSON.stringify(event), encoding: 'utf8' });
    assert.deepEqual(JSON.parse(run.stdout), [home, ['hook', 'first', 'g1'], event]);
    const original = read(file);
    writeFileSync(file, 'edited');
    assert.equal(work(), null);
    writeFileSync(file, original);
    mkdirSync(join(project, 'lib/.git'));
    assert.equal(work({ cwd: join(project, 'lib') }), null);
    renameSync(project, project + '-old');
    mkdirSync(project);
    assert.equal(work(), null);
    const undo = planLink({ ...opts, remove: true }).apply();
    assert(!existsSync(file));
    assert.deepEqual(JSON.parse(read(settings)), {});
    undo();
    assert.equal(read(file), original);
    assert.equal(JSON.parse(read(settings)).hooks.SessionStart[0].hooks[0].command, command);
  });
}

test('hook collision detection runs at preview, commit and delivery. Unrelated profile settings survive', t => {
  const { home, connect } = fixture(t);
  const path = join(home, '.claude');
  const project = join(home, 'shop');
  const opts = connect({ path, delivery: 'hook', projects: [project] });
  const settings = join(path, 'settings.json');
  mkdirSync(path);
  mkdirSync(join(project, '.claude'), { recursive: true });
  const conflict = JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'node team-memory/context.mjs' }] }] } });
  const local = join(project, '.claude/settings.local.json');
  writeFileSync(settings, conflict);
  assert.throws(() => planLink(opts), /startup hook/);
  const raw = '{"theme": "dark"}';
  writeFileSync(settings, raw);
  chmodSync(settings, 0o640);
  const first = planLink(opts);
  writeFileSync(local, conflict);
  assert.throws(() => first.apply(), /startup hook/);
  assert.equal(read(settings), raw);
  rmSync(local);
  const undo = planLink(opts).apply();
  assert.equal(statSync(settings).mode & 0o777, 0o640);
  undo();
  assert.equal(read(settings), raw);
  assert.equal(statSync(settings).mode & 0o777, 0o640);
  planLink(opts).apply();
  assert.equal(linkStatus(opts), 'installed');
  writeFileSync(local, conflict);
  assert.equal(linkStatus(opts), 'unavailable');
  const updated = { ...JSON.parse(read(settings)), modified: 'keep' };
  writeFileSync(settings, JSON.stringify(updated));
  planLink({ ...opts, remove: true }).apply();
  assert.deepEqual(JSON.parse(read(settings)), { theme: 'dark', modified: 'keep' });
});

test('a busy settings writer rolls back the new launcher and leaves the other writer untouched', t => {
  const { home, connect } = fixture(t);
  const path = join(home, '.claude');
  const project = join(home, 'site');
  mkdirSync(project);
  mkdirSync(path);
  const opts = connect({ path, delivery: 'hook', projects: [project] });
  const plan = planLink(opts);
  const busy = plan.summary.settings + '.adapter.tmp';
  writeFileSync(busy, 'pending');
  assert.throws(() => plan.apply(), /EEXIST/);
  assert(!existsSync(plan.summary.file));
  assert(!opts.input.anchor);
  assert.deepEqual(readdirSync(path), ['settings.json.adapter.tmp']);
  assert.equal(read(busy), 'pending');
});

test('in-place checkout redirects, removed runtimes and revoked launchers prevent further startup', t => {
  const { home, runtime, connect } = fixture(t);
  const project = join(home, 'checkout');
  const pointer = join(project, '.git');
  mkdirSync(project);
  writeFileSync(pointer, 'gitdir: ../trusted');
  const opts = connect({ delivery: 'hook', projects: [project] });
  const install = planLink(opts);
  install.apply();
  assert.equal(linkStatus(opts), 'installed');
  writeFileSync(pointer, 'gitdir: ../different');
  assert.equal(linkStatus(opts), 'unavailable');
  writeFileSync(pointer, 'gitdir: ../trusted');
  rmSync(runtime);
  assert.equal(linkStatus(opts), 'missing');
  planLink({ ...opts, remove: true }).apply();
  assert(!existsSync(install.summary.file));
});

test('fully installed skill and hook retrieve the same approved revision from outside the source tree', async t => {
  const { command } = await import('../src/engine.mjs');
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'installed links '));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const project = join(home, 'project');
  mkdirSync(project);
  const env = { HOME: home, PATH: dirname(process.execPath) };
  function confirmed(action, args) {
    const { confirm } = command(home, action, args);
    assert(confirm);
    return command(home, action, { ...args, confirm });
  }
  const skill = confirmed('start', { id: 'reader', host: 'codex', work: 'orders', title: 'Orders',
    path: join(home, '.codex'), delivery: 'skill' });
  const hook = confirmed('connect', { id: 'writer', host: 'claude', works: ['orders'],
    path: join(home, '.claude'), projects: [project], delivery: 'hook' });
  const draft = command(home, 'propose', { work: 'orders', topic: 'priority', text: 'List payment failures first' });
  confirmed('resolve', { work: 'orders', ...draft, choice: 'always' });
  const reader = read(skill.link.file).split('\n').find(line => line.endsWith(' context'));
  const startup = JSON.parse(read(hook.link.settings)).hooks.SessionStart[0].hooks[0].command;
  function shell(line, cwd) {
    const run = spawnSync('/bin/sh', ['-c', line], { cwd, env, encoding: 'utf8',
      input: JSON.stringify({ cwd, hook_event_name: 'SessionStart', source: 'startup' }) });
    assert.equal(run.status, 0, run.stderr);
    return JSON.parse(run.stdout);
  }
  const ctx = shell(reader, project);
  const output = shell(startup, project).hookSpecificOutput;
  assert.equal(output.hookEventName, 'SessionStart');
  assert(output.additionalContext.includes(ctx.revision));
  assert(output.additionalContext.includes('List payment failures first'));
  assert.deepEqual(shell(startup, home), {});
  confirmed('disconnect', { id: hook.connection.id });
  assert(!existsSync(hook.link.file));
  assert.equal(shell(reader, project).revision, ctx.revision);
});
