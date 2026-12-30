import test from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync,
  rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { planBot, botStatus } from '../src/bot.mjs';
import { legacyInstructions } from '../src/coordinator.mjs';
import { plan } from '../src/install.mjs';
import { wizard } from '../src/wizard.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'tactpin-mode-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const home = join(dir, 'home');
  const root = join(dir, 'app');
  const botHome = join(home, "editor's assistant");
  const env = { HOME: home, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', PATH: process.env.PATH };
  const brain = join(home, '.tactpin');
  const runtime = join(home, '.local/share/tactpin/releases/0.3.0');
  mkdirSync(botHome, { recursive: true, mode: 0o700 });
  writeFileSync(join(botHome, 'SOUL.md'), 'Owner instructions');
  execFileSync('git', ['init', '-q', '--template=', root], { env });
  const profile = join(home, '.claude/settings.json');
  return { project: root, root, common: join(root, '.git'), source: join(dir, 'src'), dir, home, env, brain,
    runtime, profile, script: join(runtime, 'cli.mjs'), id: 'shop', agent: 'claude', botHome, mode: 'existing-bot' };
}

test('new bot creates a private role and one scoped skill, preserves personal instructions', t => {
  const f = fixture(t);
  mkdirSync(f.brain, { mode: 0o700 });
  const opts = { ...f, mode: 'new-bot', botHome: undefined };
  const setup = planBot(opts);
  const { directory, skill } = setup.bot;
  assert(!existsSync(directory));
  assert.equal(setup.apply(), 6);
  assert.equal(lstatSync(directory).mode & 0o777, 0o700);
  for (const file of ['AGENTS.md', 'CLAUDE.md', 'SOUL.md', 'skills/delegate/SKILL.md', 'skills/interview/SKILL.md']) {
    assert.equal(lstatSync(join(directory, file)).mode & 0o777, 0o600);
  }
  assert(readFileSync(skill, 'utf8').includes(f.root));
  const soul = join(directory, 'SOUL.md');
  writeFileSync(soul, 'Keep me');
  const again = planBot({ ...opts, previous: setup.record });
  assert.equal(again.apply(), 0);
  assert.equal(readFileSync(soul, 'utf8'), 'Keep me');
  rmSync(soul);
  symlinkSync(join(directory, 'CLAUDE.md'), soul);
  assert.throws(() => planBot({ ...opts, previous: setup.record }));
});

test('preview includes registry, private directories and release files, then omits existing folders', t => {
  const f = fixture(t);
  const first = plan({ ...f, mode: 'agent-only', botHome: undefined });
  const review = first.preview('');
  assert.equal(review.registry, join(f.brain, 'projects.json'));
  assert.deepEqual(review.createDirectories, [f.brain, ...['areas', 'judgment', 'lessons', 'loops', 'inbox', 'evals'].map(d => join(f.brain, d))]);
  assert(review.installModules.includes('onboarding.mjs'));
  assert(!existsSync(f.brain));
  first.apply();
  for (const dir of review.createDirectories) assert(lstatSync(dir).isDirectory());
  for (const file of review.installModules) assert(existsSync(join(f.runtime, file)));
  const repeat = plan({ ...f, mode: 'agent-only', botHome: undefined }).preview('');
  assert.deepEqual(repeat.createDirectories, []);
  assert.deepEqual(repeat.installModules, []);
});

test('an invalid per-agent bot path cannot direct disconnect to an unrelated folder', t => {
  const f = fixture(t);
  const setup = plan(f);
  setup.apply();
  const path = join(f.brain, 'projects.json');
  const db = JSON.parse(readFileSync(path, 'utf8'));
  const link = db.projects[0].onboarding.claude;
  for (const dir of ['elsewhere', f.brain, '/', f.botHome + '/../another']) {
    link.directory = dir;
    writeFileSync(path, JSON.stringify(db));
    assert.throws(() => plan({ ...f, remove: true }), /registration/);
    assert(existsSync(setup.summary.bot.skill));
  }
});

test('a missing bot procedure is diagnosed without overwriting personal edits', t => {
  const f = fixture(t);
  const opt = { ...f, mode: 'new-bot', botHome: undefined };
  const { bot } = plan(opt).apply();
  writeFileSync(join(bot.directory, 'SOUL.md'), 'Custom');
  const procedure = join(bot.directory, 'skills/interview/SKILL.md');
  rmSync(procedure);
  const status = () => plan({ ...opt, inspectOnly: true }).summary;
  assert.deepEqual(status().bot.missing, ['skills/interview/SKILL.md']);
  assert.equal(status().coordinator, bot.directory);
  assert.deepEqual(plan(opt).preview('').bot.create, [procedure]);
  plan(opt).apply();
  assert.deepEqual(status().bot.missing, []);
  assert.equal(readFileSync(join(bot.directory, 'SOUL.md'), 'utf8'), 'Custom');
});

test('new bot upgrade refreshes only the exact 0.2 entry point', t => {
  const f = fixture(t);
  const dir = join(f.brain, 'coordinator');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const agents = join(dir, 'AGENTS.md');
  writeFileSync(agents, legacyInstructions(f.brain));
  const setup = planBot({ ...f, mode: 'new-bot', botHome: undefined });
  assert.deepEqual(setup.bot.refresh, [agents]);
  setup.apply();
  assert(readFileSync(agents, 'utf8').includes(f.script));
  writeFileSync(agents, 'custom text');
  const repeat = planBot({ ...f, mode: 'new-bot', botHome: undefined, previous: setup.record });
  assert.deepEqual(repeat.bot.refresh, []);
  assert(repeat.bot.preserved.includes(agents));
  repeat.apply();
  assert.equal(readFileSync(agents, 'utf8'), 'custom text');
});

test('reject missing, empty, linked, Git and overlapping homes before any writes', t => {
  const f = fixture(t);
  const empty = join(f.dir, 'empty'), link = join(f.dir, 'linked');
  mkdirSync(empty);
  symlinkSync(f.botHome, link);
  for (const botHome of [empty, link, f.home, f.root, f.brain, f.runtime, f.source, join(f.dir, 'missing')]) {
    assert.throws(() => plan({ ...f, botHome }));
  }
  mkdirSync(join(f.botHome, '.git'));
  assert.throws(() => plan(f));
  assert(!existsSync(f.brain));
  assert(!existsSync(f.profile));
});

test('reject skill conflicts and a bot folder replaced after preview', t => {
  const f = fixture(t);
  const first = plan(f);
  const { skill } = first.summary.bot;
  renameSync(f.botHome, f.botHome + '-before');
  mkdirSync(f.botHome);
  writeFileSync(join(f.botHome, 'SOUL.md'), 'different bot');
  assert.notEqual(plan(f).preview('').confirm, first.preview('').confirm);
  assert.throws(() => first.apply(), /changed/);
  assert(!existsSync(skill));
  assert(!existsSync(f.profile));
  symlinkSync(f.root, join(f.botHome, 'skills'));
  assert.throws(() => plan(f));
  rmSync(join(f.botHome, 'skills'));
  mkdirSync(join(skill, '..'), { recursive: true });
  writeFileSync(skill, 'Foreign instructions');
  assert.throws(() => plan(f), /unrelated/);
  assert.equal(readFileSync(skill, 'utf8'), 'Foreign instructions');
});

test('a changed skill interrupts diagnostics and is left alone on disconnect', t => {
  const f = fixture(t), link = planBot(f);
  link.apply();
  const status = remove => botStatus(link.record, f.brain, f.id, f.agent, remove);
  assert.equal(status().state, 'installed');
  writeFileSync(link.bot.skill, 'owner edit');
  assert.equal(status(true).state, 'edited');
  assert.equal(readFileSync(link.bot.skill, 'utf8'), 'owner edit');
  renameSync(f.botHome, f.botHome + '-moved');
  assert.equal(status(true).state, 'unavailable');
});

test('setup rollback removes new bot files when host settings change during the review', t => {
  const f = fixture(t), s = plan(f);
  mkdirSync(join(f.home, '.claude'));
  writeFileSync(f.profile, '{"theme":"dark"}');
  assert.throws(() => s.apply(), /changed/);
  assert(!existsSync(s.summary.bot.skill));
  assert.equal(readFileSync(f.profile, 'utf8'), '{"theme":"dark"}');
  assert.equal(readFileSync(join(f.botHome, 'SOUL.md'), 'utf8'), 'Owner instructions');
});

for (const [choice, mode] of [['1','existing-bot'], ['2','new-bot'], ['3','agent-only']]) {
  test('interactive onboarding previews, cancels, and confirms ' + mode, async t => {
    const { home, env, project, botHome, profile, brain } = fixture(t);
    const run = async confirm => {
      const prompts = [], output = [];
      const answers = [choice, ...(choice === '1' ? [botHome] : []), 'claude', 'shop', '보고는 세 줄로.', confirm];
      const r = await wizard({ home, env, project, lang: 'ko' }, async prompt => {
        prompts.push(prompt);
        return answers.shift();
      }, text => output.push(text));
      assert.equal(answers.length, 0);
      assert.equal(prompts.filter(x => x.includes('절대 경로')).length, choice === '1' ? 1 : 0);
      const p = output.find(line => line.includes('변경 내용 확인'));
      assert(p.includes('보고는 세 줄로.'));
      assert(p.includes(project));
      assert.equal(p.includes(botHome), choice === '1');
      assert.equal(p.includes(join(brain, 'coordinator')), choice === '2');
      if (r.applied) assert.equal(r.onboardingMode, mode);
      return r;
    };
    assert.equal((await run('')).cancelled, true);
    assert(!existsSync(profile) && !existsSync(brain));
    assert.equal((await run('APPLY')).applied, true);
    assert.equal(existsSync(join(brain,'coordinator')), choice === '2');
    assert.equal(existsSync(join(botHome,'skills')), choice === '1');
  });
}
