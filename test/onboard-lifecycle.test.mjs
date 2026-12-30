import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { name, version } from '../src/identity.mjs';

const source = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const read = path => readFileSync(path, 'utf8');

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'onboarding-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, 'owner home');
  mkdirSync(home, { mode: 0o700 });
  const env = { HOME: home, PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const brain = join(home, '.' + name);
  const coordinator = join(brain, 'coordinator');
  const installed = join(home, '.local', 'share', name, 'releases', version, 'cli.mjs');
  function project(id, agent = 'claude') {
    const dir = join(root, id, 'app');
    if (!existsSync(dir)) execFileSync('git', ['init', '-q', '--template=', dir], { cwd: root, env });
    return { id, agent, dir };
  }
  function bot(label) {
    const dir = join(home, label);
    mkdirSync(join(dir, 'skills', 'other'), { recursive: true, mode: 0o700 });
    for (const file of ['SOUL.md', 'AGENTS.md', 'CLAUDE.md', 'MEMORY.md', 'skills/other/SKILL.md']) {
      writeFileSync(join(dir, file), label + ' ' + file + '\r\n', { mode: 0o600 });
    }
    return dir;
  }
  function run({ dir, agent }, command, options = [], reject = false) {
    const entry = command === 'setup' ? source : installed;
    const args = [entry, command, '--project', dir, '--agent', agent, ...options];
    const result = spawnSync(process.execPath, args, { cwd: root, env, encoding: 'utf8', timeout: 15000 });
    assert.equal(result.status, reject ? 1 : 0, result.stderr || result.stdout);
    if (!reject) return JSON.parse(result.stdout);
  }
  const setup = ({ id }, mode, dir) => ['--id', id, '--mode', mode, ...(dir ? ['--bot-home', dir] : [])];
  function connect(target, mode, dir) {
    const args = setup(target, mode, dir);
    const preview = run(target, 'setup', args);
    assert.equal(preview.onboardingMode, mode);
    assert.equal(preview.applied, false);
    const receipt = run(target, 'setup', [...args, '--apply', '--confirm', preview.confirm]);
    assert.equal(receipt.applied, true);
    return preview.bot;
  }
  const disconnect = target => run(target, 'disconnect', ['--apply']);
  return { brain, coordinator, project, bot, run, setup, connect, disconnect };
}

function snapshot(dir) {
  const files = {};
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) Object.assign(files, snapshot(path));
    else files[path] = read(path);
  }
  return files;
}

test('an existing bot keeps its instructions and gets one removable skill per project', t => {
  const f = fixture(t);
  const home = f.bot('my assistant');
  const original = snapshot(home);
  const shop = f.project('shop'), desk = f.project('desk');
  const first = f.connect(shop, 'existing-bot', home);
  assert.equal(first.directory, home);
  assert(first.skill.startsWith(join(home, 'skills') + sep));
  const firstText = read(first.skill);
  assert(firstText.includes(shop.dir));
  const again = f.connect(shop, 'existing-bot', home);
  assert.equal(again.skill, first.skill);
  assert.deepEqual(snapshot(home), { ...original, [first.skill]: firstText });
  const second = f.connect(desk, 'existing-bot', home);
  assert.notEqual(second.skill, first.skill);
  assert(read(second.skill).includes(desk.dir));
  f.disconnect(shop);
  assert(!existsSync(first.skill));
  assert.equal(f.run(desk, 'doctor').configured, true);
  assert.deepEqual(snapshot(home), { ...original, [second.skill]: read(second.skill) });
  f.disconnect(desk);
  assert.deepEqual(snapshot(home), original);
  assert(!existsSync(f.coordinator));
});

test('removing one agent preserves the other agent and customized skill', t => {
  const f = fixture(t);
  const home = f.bot('assistant');
  const first = f.project('shared'), second = f.project('shared', 'codex');
  const claude = f.connect(first, 'existing-bot', home);
  const codex = f.connect(second, 'existing-bot', home);
  assert.notEqual(claude.skill, codex.skill);
  const edited = read(claude.skill) + '\nMy custom instruction.\n';
  writeFileSync(claude.skill, edited);
  f.disconnect(first);
  assert.equal(read(claude.skill), edited);
  assert(existsSync(codex.skill));
  assert.equal(f.run(second, 'context').id, 'shared');
  f.run(first, 'context', [], true);
  f.disconnect(second);
  assert(!existsSync(codex.skill));
  assert.equal(read(claude.skill), edited);
});

test('agent-only creates no bot and cannot silently switch modes', t => {
  const f = fixture(t);
  const shop = f.project('shop');
  assert.equal(f.connect(shop, 'agent-only'), null);
  assert(!existsSync(f.coordinator));
  assert.equal(f.run(shop, 'context').id, 'shop');
  f.run(shop, 'setup', f.setup(shop, 'new-bot'), true);
  assert(!existsSync(f.coordinator));
  const map = join(f.brain, 'areas', 'shop.md');
  const before = read(map);
  f.disconnect(shop);
  const created = f.connect(shop, 'new-bot');
  assert.equal(created.directory, f.coordinator);
  assert.equal(read(map), before);
  for (const file of ['AGENTS.md', 'CLAUDE.md', 'SOUL.md', 'skills/delegate/SKILL.md', 'skills/interview/SKILL.md']) {
    assert(existsSync(join(f.coordinator, file)));
  }
  assert(existsSync(created.skill));
});

test('agent-only can coexist with a new bot and leaves customized instructions alone', t => {
  const f = fixture(t);
  const shop = f.project('shop'), desk = f.project('desk');
  const first = f.connect(shop, 'new-bot');
  writeFileSync(join(f.coordinator, 'SOUL.md'), 'Owner customization\n');
  const original = snapshot(f.coordinator);
  assert.equal(f.connect(shop, 'new-bot').skill, first.skill);
  assert.equal(f.connect(desk, 'agent-only'), null);
  f.disconnect(desk);
  assert.deepEqual(snapshot(f.coordinator), original);
  f.disconnect(shop);
  const disconnected = snapshot(f.coordinator);
  assert.equal(disconnected[join(f.coordinator, 'SOUL.md')], 'Owner customization\n');
  assert.equal(f.connect(shop, 'agent-only'), null);
  assert.deepEqual(snapshot(f.coordinator), disconnected);
});

test('a setup token binds both the onboarding path and the chosen existing bot', t => {
  const f = fixture(t);
  const shop = f.project('shop');
  const one = f.bot('first'), two = f.bot('second');
  const initial = [snapshot(one), snapshot(two)];
  const args = f.setup(shop, 'existing-bot', one);
  const preview = f.run(shop, 'setup', args);
  const apply = ['--apply', '--confirm', preview.confirm];
  f.run(shop, 'setup', [...f.setup(shop, 'existing-bot', two), ...apply], true);
  f.run(shop, 'setup', [...f.setup(shop, 'new-bot'), ...apply], true);
  f.run(shop, 'setup', [...f.setup(shop, 'agent-only'), ...apply], true);
  assert(!existsSync(f.brain));
  assert.deepEqual([snapshot(one), snapshot(two)], initial);
});
