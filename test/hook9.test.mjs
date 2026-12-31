import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { command } from '../src/engine.mjs';
import { renderBrief } from '../src/brief.mjs';
import { readHint } from '../src/reader.mjs';
import { disk, release } from '../src/vault.mjs';

const text = (path) => readFileSync(path, 'utf8');
const json = (path) => JSON.parse(text(path));
const write = (path, data) => writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data));
const startup = (output) => output.hookSpecificOutput?.additionalContext;
const work = 'alpha';
const second = 'beta';
const reference = { library: 'notes', key: '0001' };
const grant = { ...reference, work, first: 1, last: 1 };

function setup(t, { sharedLauncher = true, lang = 'en', host = 'claude', classify = false } = {}) {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'reader test $HOME '));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const a = join(home, 'main'),
    b = join(home, 'calendar'),
    other = join(home, 'clone');
  const path = join(home, 'profile'),
    from = join(home, 'original');
  const mkdir = (dir) => mkdirSync(dir, { mode: 0o700, recursive: true });
  for (const dir of [a, b, other, path, from]) mkdir(dir);
  const env = {
    HOME: home,
    PATH: process.env.PATH,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    [host === 'claude' ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME']: path,
  };
  for (const dir of [a, b, other]) {
    for (const argv of [
      ['init', '-q'],
      ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '--allow-empty', '-qm', 'test'],
      ['remote', 'add', 'origin', 'https://example.invalid/app.git'],
    ])
      execFileSync('git', ['-C', dir, ...argv], { env, stdio: 'pipe' });
  }
  const tree = join(home, 'child');
  execFileSync('git', ['-C', a, 'worktree', 'add', '--detach', '-q', tree, 'HEAD'], { env, stdio: 'pipe' });
  const run = (action, input = {}) => command(home, action, input);
  const apply = (action, input) => run(action, { ...input, confirm: run(action, input).confirm });
  const { root } = apply('start', { work, lang, title: 'Private meeting notes', id: 'desk', host: 'local' });
  apply('work', { work: second, title: 'Private calendar' });
  write(join(from, 'internal-name.md'), 'Reader approved.\nNever share this draft.\n');
  apply('import', { work, library: 'notes', from, format: 'generic' });
  if (classify) {
    const lib = { work, library: 'notes' };
    const [{ path, hash }] = run('coverage', lib).records;
    apply('organize', {
      ...lib,
      entries: [{ path, hash, target: work, related: [second], mode: classify, reason: 'For meetings.' }],
    });
  }
  apply('publish', grant);
  apply('publish', { ...grant, target: second, first: 2, last: 2 });
  apply('live', { work, id: 'schedule', title: 'Time', text: 'Thursday' });
  apply('guide', {
    work,
    items: [
      { task: 'Reports', title: 'Form', ...reference },
      { task: 'Agenda', title: 'Time', live: 'schedule' },
    ],
  });
  const request = {
    id: 'private-connection',
    works: [work, second],
    host,
    path,
    roles: ['read'],
    projects: [a, b],
    projectWorks: { [a]: work, [b]: second },
    delivery: 'hook',
    linkedWorktrees: true,
    sharedLauncher,
  };
  const { connection, link } = apply('connect', request);
  const shell = (cmd, cwd, overrides = {}, input = '') =>
    spawnSync('/bin/sh', ['-c', cmd], {
      cwd,
      env: { ...env, ...overrides },
      encoding: 'utf8',
      input,
      timeout: 10000,
    });
  const fire = (cwd = a, extra = {}, overrides = {}) => {
    const data = { cwd, source: 'startup', hook_event_name: 'SessionStart', ...extra };
    const r = shell(link.command, cwd, overrides, JSON.stringify(data));
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout || '{}');
  };
  const open = (cwd = a) => {
    const body = startup(fire(cwd));
    const lines = body.split('\n').filter((v) => v.startsWith('node "$HOME/'));
    assert.equal(lines.length, 1);
    assert(
      lines[0].startsWith('node "$HOME/.local/share/tactpin/releases/' + release + '/reader.mjs" ' + host + ' '),
    );
    assert(!body.includes(home) && !body.includes(connection.id) && !body.includes(connection.generation));
    return lines[0];
  };
  function conflict(
    dir,
    contents = {
      hooks: {
        SessionStart: [{ hooks: [{ type: 'command', command: 'node private-project/load-context.mjs' }] }],
      },
    },
  ) {
    mkdir(join(dir, '.claude'));
    write(join(dir, '.claude/settings.local.json'), contents);
  }
  return {
    home,
    path,
    a,
    b,
    tree,
    other,
    link,
    root,
    request,
    connection,
    run,
    apply,
    shell,
    fire,
    open,
    conflict,
  };
}

function denied(result) {
  assert.notEqual(result.status, 0);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /probe/);
  assert.doesNotMatch(result.stderr, /Reader approved|Never share|private|Thursday/);
}

for (const sharedLauncher of [false, true]) {
  test(
    'registered checkout receives an explicit, redacted stop on a local conflict: shared=' + sharedLauncher,
    (t) => {
      const f = setup(t, { sharedLauncher });
      const call = f.open(f.tree);
      const receipt = f.run('probe', { id: f.connection.id, cwd: f.tree }).works[0].lastOutput;
      f.conflict(f.tree);
      const warning = startup(f.fire(f.tree));
      assert.match(warning, /Stop.*probe.*hook-conflict/);
      assert.doesNotMatch(
        warning,
        /Tactpin ·|alpha|beta|Reader approved|Thursday|private-project|reader\.mjs|internal-name/,
      );
      assert(!warning.includes(f.home) && !warning.includes(f.connection.generation));
      assert.equal(
        startup(f.fire(f.tree, { hook_event_name: 'SubagentStart', agent_type: 'general-purpose' })),
        warning,
      );
      assert.deepEqual(f.fire(f.tree, { hook_event_name: 'SubagentStart', agent_type: 'Explore' }), {});
      assert.deepEqual(f.fire(f.tree, { source: 'unexpected' }), {});
      const probe = f.run('probe', { id: f.connection.id, cwd: f.tree });
      assert.equal(probe.checkout.reason, 'hook-conflict');
      assert.equal(probe.works[0].lastOutput.at, receipt.at);
      denied(f.shell(call + ' notes/0001', f.tree));
      assert.match(startup(f.fire(f.a)), /Thursday/);
      assert.match(startup(f.fire(f.b)), /Tactpin · beta/);
      f.conflict(f.tree, '{invalid');
      assert.match(startup(f.fire(f.tree)), /settings-unreadable/);
      f.conflict(f.tree, {});
      assert.match(startup(f.fire(f.tree)), /Thursday/);
    },
  );

  test('profile and ledger problems produce warnings only in known checkouts: shared=' + sharedLauncher, (t) => {
    const f = setup(t, { sharedLauncher, lang: 'ko' });
    const raw = text(f.link.settings);
    write(f.link.settings, {});
    assert.match(startup(f.fire()), /중지.*hook-missing/);
    assert.deepEqual(f.fire(f.other), {});
    assert.deepEqual(f.fire(f.a, {}, { CLAUDE_CONFIG_DIR: f.home }), {});
    assert.equal(f.run('weekly').issues[0].reason, 'hook-missing');
    write(f.link.settings, raw);
    const ledger = join(f.root, '.tactpin/state.json');
    write(ledger, '{}');
    const blocked = startup(f.fire());
    assert.match(blocked, /Stop.*context-unavailable/);
    assert(!blocked.includes(f.home));
    assert.deepEqual(f.fire(f.other), {});
    assert.deepEqual(f.fire(f.a, {}, { CLAUDE_CONFIG_DIR: f.home }), {});
    renameSync(f.a, join(f.home, 'retired'));
    mkdirSync(f.a);
    assert.deepEqual(f.fire(f.a), {});
  });
}

for (const host of ['claude', 'codex']) {
  test(
    'the startup CLI opens a scoped passage without MCP and rejects a stale or copied command: ' + host,
    (t) => {
      const f = setup(t, { host });
      const reader = f.open();
      const run = (args = '', cwd = f.a, extra = {}) => f.shell(reader + args, cwd, extra);
      const full = JSON.parse(run().stdout);
      assert.equal(full.work, work);
      assert(!JSON.stringify(full).includes('internal-name'));
      assert.equal(full.revision, f.run('context', { work }).revision);
      const approved = JSON.parse(run(' notes/0001', f.tree).stdout);
      assert.equal(approved.work, work);
      assert.equal(approved.pages[0].text, 'Reader approved.');
      assert(!JSON.stringify(approved).includes('internal-name'));
      assert.equal(JSON.parse(run(' @live/schedule').stdout).pages[0].text, 'Thursday');
      for (const [arg, cwd, env] of [
        [' notes/0001', f.b],
        [' notes/0001', f.other],
        [' notes/0002'],
        [' notes/0001/other'],
        [' ../../secret'],
        [' @live/unknown'],
        [' notes/0001 extra'],
        [' notes/0001', f.a, { CLAUDE_CONFIG_DIR: f.home, CODEX_HOME: f.home }],
      ])
        denied(run(arg, cwd, env));
      const note = join(f.root, 'Work', 'Private meeting notes.md');
      write(note, text(note).replace('Thursday', 'Friday'));
      denied(run(' @live/schedule'));
      assert.equal(JSON.parse(f.shell(f.open() + ' @live/schedule', f.a).stdout).pages[0].text, 'Friday');
      const current = f.open();
      f.apply('publish', { ...grant, revoke: true });
      denied(f.shell(current + ' notes/0001', f.a));
      denied(f.shell(f.open() + ' notes/0001', f.a));
      const fresh = f.open();
      f.apply('disconnect', { id: f.connection.id });
      denied(f.shell(fresh + ' @live/schedule', f.a));
    },
  );
}

test('the installed renderer budgets a reserve for growth and prints a complete retrieval command', (t) => {
  const f = setup(t);
  const long = '문서 확인 '.repeat(128);
  for (let n = 0; n < 2; n++) f.apply('correct', { work, topic: 'History ' + n, text: long });
  const body = startup(f.fire());
  assert(Buffer.byteLength(body) <= 2600);
  assert(body.includes('Reports') && body.includes('notes/0001'));
  assert.match(body, /Omitted.*tactpin_context/);
  const cmd = f.open();
  assert.match(JSON.parse(f.shell(cmd, f.a).stdout).text, /History 1/);
  const probe = f.run('probe', { id: f.connection.id, cwd: f.a }).works[0];
  assert.equal(probe.brief.target, 2600);
  assert.equal(probe.brief.bytes, Buffer.byteLength(body));
  assert(probe.brief.remaining >= 400);
  assert(probe.brief.omittedRules > 0);
});

test('a required stop still includes a full reader even when the mandatory text alone is over budget', () => {
  const ctx = {
    work,
    revision: '123abc',
    text: '필'.repeat(2000),
    guide: {
      items: [],
      required: ['필'.repeat(2000)],
      requiredRules: [],
      missingItems: 0,
      missingRules: 0,
    },
  };
  const reader = readHint(
    { delivery: 'hook', host: 'claude', id: 'link', generation: 'one', path: '/not-for-output' },
    ctx,
  );
  const { text, diagnostics } = renderBrief(ctx, 'ko', reader);
  assert(diagnostics.blocked);
  assert.match(text, /중지/);
  assert(text.includes(reader));
  assert(!text.includes('not-for-output'));
  assert(!text.includes('필필'));
  assert(Buffer.byteLength(text) <= 3000);
});

test('the installed reader follows edits to the one adopted document only for its recipient', (t) => {
  const f = setup(t, { classify: 'reference' });
  const { documents } = f.apply('make-editable', { work, library: 'notes' });
  rmSync(join(f.home, 'original'), { recursive: true });
  const doc = join(f.root, documents[0].page);
  const get = (cmd, cwd) => f.shell(cmd + ' notes/0001', cwd);
  const alpha = f.open(),
    beta = f.open(f.b);
  assert.equal(JSON.parse(get(alpha, f.a).stdout).pages[0].text, 'Reader approved.');
  assert.equal(JSON.parse(get(beta, f.b).stdout).pages[0].text, 'Never share this draft.');
  write(doc, text(doc).replace('Reader approved.', 'Revised on Friday.'));
  denied(get(alpha, f.a));
  const fresh = f.open();
  assert.notEqual(fresh, alpha);
  assert.equal(JSON.parse(get(fresh, f.tree).stdout).pages[0].text, 'Revised on Friday.');
  assert.equal(f.open(f.b), beta);
  assert.equal(JSON.parse(get(beta, f.b).stdout).pages[0].text, 'Never share this draft.');
  write(doc, text(doc).replace('<!-- tp-section', '<!-- missing-section'));
  denied(get(fresh, f.a));
  assert.match(startup(f.fire()), /Unavailable/);
  denied(get(f.open(), f.a));
});

test('two valid profiles sharing a checkout cannot trade reader commands', (t) => {
  const f = setup(t);
  const first = f.open();
  const profile = join(f.home, 'additional');
  mkdirSync(profile, { mode: 0o700 });
  f.apply('connect', { ...f.request, id: 'second-account', path: profile });
  const overrides = { CLAUDE_CONFIG_DIR: profile };
  const second = startup(f.fire(f.a, {}, overrides))
    .split('\n')
    .find((line) => line.startsWith('node "$HOME/'));
  assert(second && first !== second);
  denied(f.shell(first + ' notes/0001', f.a, overrides));
  denied(f.shell(second + ' notes/0001', f.a));
  assert.equal(
    JSON.parse(f.shell(second + ' notes/0001', f.a, overrides).stdout).pages[0].text,
    'Reader approved.',
  );
  assert.equal(JSON.parse(f.shell(first + ' notes/0001', f.a).stdout).pages[0].text, 'Reader approved.');
});

test('a reader records only successful user requests, excluding internal context checks', (t) => {
  const f = setup(t);
  const cmd = f.open();
  const usage = () => f.run('usage', { work }).totals;
  const initial = usage();
  denied(f.shell(cmd + ' notes/0002', f.a));
  assert.deepEqual(usage(), initial);
  assert.equal(f.shell(cmd + ' notes/0001', f.a).status, 0);
  assert.deepEqual(usage(), { ...initial, sources: initial.sources + 1 });
  assert.equal(f.shell(cmd, f.a).status, 0);
  assert.deepEqual(usage(), { ...initial, sources: initial.sources + 1, context: initial.context + 1 });
});

test('a missing device registration cannot identify a checkout or authorize a reader', (t) => {
  const f = setup(t);
  const cmd = f.open();
  rmSync(disk(f.home).registry);
  assert.deepEqual(f.fire(f.a), {});
  assert.deepEqual(f.fire(f.other), {});
  denied(f.shell(cmd + ' notes/0001', f.a));
});

test('many unlisted sources still leave a usable prefix of whole keys and an exact omission count', () => {
  const references = Array.from({ length: 300 }, (_, i) => ({
    library: 'manual',
    key: String(i).padStart(4, '0'),
  }));
  const ctx = { work, revision: '123abc', text: '', references };
  const reader = readHint(
    { delivery: 'hook', host: 'claude', id: 'link', generation: 'one', path: '/not-for-output' },
    ctx,
  );
  const { text, diagnostics } = renderBrief(ctx, 'en', reader);
  const count = text.match(/manual\/\d{4}/g).length;
  assert(count > 0 && count < references.length);
  assert.equal(diagnostics.omittedReferences, references.length - count);
  assert(text.includes(reader));
  assert(Buffer.byteLength(text) <= 2600);
});

test('retiring a trusted instruction outside its markers stops the next installed session and reader', (t) => {
  const f = setup(t, { classify: 'decision' });
  const q = f.run('adopt', { ...grant, topic: 'Review' });
  const { rule } = f.apply('resolve', { work, question: q.question, proposal: q.proposal, choice: 'always' });
  f.apply('guide', { work, requiredRules: [rule], items: [{ task: 'Reports', title: 'Form', ...reference }] });
  const { documents } = f.apply('make-editable', { work, library: 'notes', rulePolicy: 'trusted' });
  const note = join(f.root, documents[0].page);
  write(note, text(note).replace('Reader approved.', 'Confirm the report date.'));
  assert.match(startup(f.fire()), /Confirm the report date/);
  const cmd = f.open();
  assert.equal(JSON.parse(f.shell(cmd + ' notes/0001', f.a).stdout).pages[0].text, 'Confirm the report date.');
  write(note, '폐기\n' + text(note));
  const blocked = startup(f.fire());
  assert.match(blocked, /Stop\./);
  assert.doesNotMatch(blocked, /Confirm the report date|Reader approved|notes\/0001/);
  const report = f.run('probe', { id: f.connection.id, cwd: f.a });
  assert(report.works[0].brief.blocked);
  assert.equal(report.works[0].brief.missingRules, 1);
  denied(f.shell(cmd + ' notes/0001', f.a));
  denied(f.shell(f.open() + ' notes/0001', f.a));
});
