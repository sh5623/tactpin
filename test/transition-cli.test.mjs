// Black-box regression checks for the 0.5.0 transitions. Every step is the real CLI in a child
// process. Each test gets a disposable HOME, a synthetic bot folder and Git repositories created
// here. There is no network access and no real profile, bot or project.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { name, version } from '../src/identity.mjs';

const source = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const read = path => readFileSync(path, 'utf8');
// The command lines a skill file gives its bot, exactly as written.
const commands = text => text.split('\n').filter(line => /^ {4}HOME=/.test(line)).map(line => line.trim());
const contextLine = lines => lines.find(line => line.includes(' context '));

function sandbox(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'tactpin-transition-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, 'owner home');
  mkdirSync(home, { mode: 0o700 });
  // A skill command calls plain node, so the Node running this test comes first on PATH.
  const env = { HOME: home, PATH: dirname(process.execPath) + delimiter + process.env.PATH,
    GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const installed = join(home, '.local', 'share', name, 'releases', version, 'cli.mjs');
  const git = (...args) => execFileSync('git', args, { cwd: root, env, stdio: 'pipe' });
  function repo(label) {
    const dir = join(root, label);
    git('init', '-q', '--template=', dir);
    return dir;
  }
  function bot() {
    const dir = join(root, 'assistant');
    mkdirSync(dir, { mode: 0o700 });
    writeFileSync(join(dir, 'SOUL.md'), 'A synthetic assistant.\n', { mode: 0o600 });
    return dir;
  }
  // init and setup run from the source, as a download would. Everything else uses the installed copy.
  function run(args, input = '') {
    const script = ['init', 'setup'].includes(args[0]) ? source : installed;
    const result = spawnSync(process.execPath, [script, ...args], { cwd: root, env, input, encoding: 'utf8', timeout: 20000 });
    assert.ifError(result.error);
    return result;
  }
  function json(args, input) {
    const result = run(args, input);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return JSON.parse(result.stdout);
  }
  // Preview first, then apply exactly that preview with its token.
  function approve(args, input) {
    const reply = json(args, input);
    const preview = reply.preview ?? reply;
    assert(typeof preview.confirm === 'string' && preview.confirm, 'the preview carries no confirm token');
    return { preview, receipt: json([...args, '--apply', '--confirm', preview.confirm], input) };
  }
  // One command line, run the way a bot runs what it copied from a skill file.
  function shell(line) {
    const result = spawnSync('/bin/sh', ['-c', line], { cwd: root, env: { HOME: home, PATH: env.PATH }, encoding: 'utf8', timeout: 20000 });
    assert.ifError(result.error);
    return result;
  }
  // A skill command that has to work. Returns its JSON reply.
  function ask(line) {
    const result = shell(line);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return JSON.parse(result.stdout);
  }
  return { root, git, repo, bot, run, json, approve, shell, ask };
}

const shopRule = 'Refund summaries open with the delayed cases.';
// A hyphen and a digit keep this ID out of temporary folder names and ordinary error text.
const otherId = 'harbor-7';
const otherRule = 'Berth invoices are quoted in euros.';

// 0.4 kept a bot skill on the path it was first connected from. Once that path belonged to another
// project, the same command line returned that project's preferences. Both ways of connecting two
// checkouts are covered: one hook for the whole profile, and a local hook in each worktree.
for (const [label, scope] of [['one profile hook', []], ['a local hook in each worktree', ['--local']]]) {
  test('commands from an earlier skill reveal nothing once their first path holds another project · ' + label, t => {
    const f = sandbox(t);
    const bot = f.bot();
    const main = f.repo('shop');
    const temporary = join(f.root, 'temporary');
    f.git('-C', main, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      'commit', '-q', '--allow-empty', '-m', 'fixture');
    f.git('-C', main, 'worktree', 'add', '-q', '--detach', temporary);
    // Connects the existing bot the usual way and returns the path of its skill for that project.
    const connect = (dir, id, rule) => f.approve(['setup', '--mode', 'existing-bot', '--bot-home', bot,
      '--project', dir, '--id', id, '--agent', 'claude', ...scope, ...(rule ? ['--rule-stdin'] : [])], rule).preview.bot.skill;

    // The bot meets the project in a temporary worktree first. That skill is the earlier SKILL.md.
    const skill = connect(temporary, 'shop', shopRule);
    const earlier = commands(read(skill));
    const context = contextLine(earlier);
    assert(context?.includes(temporary), 'the first skill does not address the first path');
    const first = f.ask(context);
    assert.equal(first.id, 'shop');
    assert(first.text.includes(shopRule), 'the first skill does not return its own project');
    // The main checkout is connected the same way.
    connect(main, 'shop');

    // Releasing the first path may be refused, or accepted with the earlier skill taken away.
    const before = read(skill);
    const release = f.run(['disconnect', '--project', temporary, '--agent', 'claude', ...scope, '--apply']);
    if (release.status === 0) {
      assert(!existsSync(skill) || !read(skill).includes(context), 'the bot kept the command for the released path');
    } else {
      assert.equal(read(skill), before, 'a refused release changed the skill');
    }

    // The worktree goes away and a different repository takes over the same path.
    f.git('-C', main, 'worktree', 'remove', '--force', temporary);
    rmSync(temporary, { recursive: true, force: true });
    f.repo('temporary');
    const current = f.ask(contextLine(commands(read(connect(temporary, otherId, otherRule)))));
    assert.equal(current.id, otherId);
    assert(current.text.includes(otherRule), 'the other project is not readable, so nothing could leak');

    // Every line of the earlier skill, plus two readers a bot derives by replacing the verb as the skill tells it to.
    const derived = ['status', 'queue'].map(verb => context.replace(' context ', ' ' + verb + ' '));
    for (const line of [...earlier, ...derived]) {
      const stale = f.shell(line);
      const output = stale.stdout + stale.stderr;
      const verb = / (\w+) --agent /.exec(line)?.[1] ?? line;
      assert(!output.includes(otherRule) && !output.includes(otherId), 'the earlier ' + verb + ' command revealed the other project');
      assert.notEqual(stale.status, 0, 'the earlier ' + verb + ' command still runs on the reused path');
    }
  });
}

// 0.4 turned a standalone space into a project for good. After the last disconnect neither
// --space nor a new init could reach what the space had learned.
test('a standalone space returns with its knowledge after its last project connection is removed', t => {
  const f = sandbox(t);
  const repo = f.repo('desk project');
  const space = ['--space', 'desk'];
  const project = agent => ['--project', repo, '--agent', agent];
  const rule = 'Handover notes open with the delayed refunds.';
  // Proposes one decision and approves it for the whole space or project.
  function learn(target, topic, text) {
    const { id } = f.json(['inbox', ...target], JSON.stringify({ kind: 'decision', topic, text, source: 'owner feedback' }));
    const { confirm } = f.json(['review', ...target, '--item', id]);
    assert.equal(f.json(['resolve', ...target, '--item', id, '--choice', 'project', '--confirm', confirm]).status, 'applied');
    return text;
  }
  function knows(target, texts) {
    const reply = f.json(['context', ...target]);
    assert.equal(reply.id, 'desk');
    for (const text of texts) assert(reply.text.includes(text), 'context lost: ' + text);
  }

  f.approve(['init', '--id', 'desk', '--rule-stdin'], rule);
  const alone = learn(space, 'closing', 'Each note ends with the next owner.');
  knows(space, [rule, alone]);

  // A Git project takes the same ID. The space is attached with what it already knows.
  const connect = agent => f.approve(['setup', '--mode', 'agent-only', ...project(agent), '--id', 'desk']);
  connect('claude');
  knows(project('claude'), [rule, alone]);
  const attached = learn(project('claude'), 'vendors', 'Vendor names are written in full.');
  connect('codex');

  // One of two connections goes. It is still a project and nothing is lost.
  f.json(['disconnect', ...project('claude'), '--apply']);
  knows(project('codex'), [rule, alone, attached]);

  // The last connection goes. The standalone space answers again, including the decision made while attached.
  f.json(['disconnect', ...project('codex'), '--apply']);
  knows(space, [rule, alone, attached]);
  assert.notEqual(f.run(['context', ...project('codex')]).status, 0, 'the disconnected project still answers');
});
