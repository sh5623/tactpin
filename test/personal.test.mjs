import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  cpSync,
  realpathSync,
  readdirSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { command } from '../src/engine.mjs';
import { fileURLToPath } from 'node:url';
const source = fileURLToPath(new URL('../src/tactpin.mjs', import.meta.url));
const start = { work: 'weekly', title: '주간 보고', lang: 'ko', host: 'claude', id: 'writer' };
const w = { work: start.work };
function fixture(t) {
  const folder = mkdtempSync(join(realpathSync(tmpdir()), 'tactpin local '));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const home = join(folder, 'home');
  mkdirSync(home);
  const run = (action, input = {}) => command(home, action, input);
  function commit(action, input) {
    const p = run(action, input);
    assert(p.confirm && p.preview);
    return run(action, { ...input, confirm: p.confirm });
  }
  return { folder, home, run, commit };
}
const auth = (c) => ({ ...w, by: c.id, generation: c.generation });
const proposal = { topic: 'priority', text: '주문이 먼저', checks: { before: [['주문', '검색']] } };

test('first run is private, portable, and executes without the checkout', (t) => {
  const { home, run, commit } = fixture(t);
  const p = run('start', start);
  assert.deepEqual(readdirSync(home), []);
  assert.throws(() => run('start', { ...start, confirm: p.confirm, title: '바뀜' }));
  const { root, runtime, connection } = commit('start', start);
  assert.deepEqual(readdirSync(root).filter((f) => !f.startsWith('.')).sort(), ['Inbox', 'Start.md', 'Work']);
  const env = { HOME: home, PATH: process.env.PATH };
  const invoke = (file, action, i) =>
    JSON.parse(execFileSync(process.execPath, [file, action], { env, cwd: home, input: JSON.stringify(i) }));
  assert.equal(invoke(runtime, 'status', {}).root, root);
  assert.equal(invoke(source, 'context', auth(connection)).text, '');
  const moved = join(root, 'Work', '새 이름.md');
  renameSync(join(root, 'Work', '주간 보고.md'), moved);
  writeFileSync(moved, '\nA draft correction\n', { flag: 'a' });
  run('refresh');
  const note = readFileSync(moved, 'utf8');
  const n = note.split('\n').indexOf('A draft correction') + 1;
  const q = run('note', { ...w, topic: 'order', first: n, last: n });
  assert.equal(run('context', w).text, '');
  commit('resolve', { ...w, ...q, choice: 'always' });
  assert.match(run('context', w).text, /A draft correction/);
  assert.equal(readFileSync(moved, 'utf8'), note);
  writeFileSync(join(root, 'Start.md'), 'keep my change');
  assert(run('refresh').warnings.length);
  assert.equal(readFileSync(join(root, 'Start.md'), 'utf8'), 'keep my change');
  writeFileSync(join(root, '.tactpin', 'state.json'), '{}');
  assert.throws(() => run('context', auth(connection)), /ledger/);
});

test('two bots on one host, scoped proposals, single sender, retroactive checks and revocation', (t) => {
  const { folder, run, commit } = fixture(t);
  const first = commit('start', start).connection;
  commit('work', { work: 'private', title: '다른 업무' });
  const add = (id, mode) => {
    const path = join(folder, id);
    if (mode === 'existing-bot') {
      mkdirSync(path);
      writeFileSync(join(path, 'SOUL.md'), 'my role');
    }
    return commit('connect', { id, host: 'claude', mode, works: ['weekly'], path }).connection;
  };
  const a = auth(add('ops', 'existing-bot')),
    b = auth(add('stats', 'new-bot'));
  const other = auth(commit('connect', { id: 'other', host: 'codex', works: ['weekly'] }).connection);
  assert.throws(() => run('context', { ...a, work: 'private' }));
  assert.throws(() => run('context', { ...b, generation: a.generation }));
  const q = run('propose', { ...a, ...proposal });
  const q2 = run('propose', { ...b, topic: 'priority', text: '검색이 먼저' });
  assert.equal(q.question, q2.question);
  assert.equal(run('questions', w).questions.length, 1);
  const decision = { ...w, question: q.question, proposal: q.proposal, choice: 'always' };
  const outdated = run('resolve', decision);
  commit('route', { ...w, to: 'ops' });
  assert.throws(() => run('questions', b));
  const claim = run('claim', { ...a, question: q.question });
  assert.throws(() => run('claim', { ...a, question: q.question }));
  run('delivered', { ...a, claim: claim.id, question: q.question });
  assert.throws(() => run('resolve', { ...decision, confirm: outdated.confirm }));
  const draft = commit('delegate', { ...w, to: 'writer', task: 'draft', retain: true, proposals: [q2.proposal] });
  assert.equal(run('verify', { ...other, task: draft.task, output: '검색 주문' }).status, 'draft');
  const stale = run('delegate', { ...a, to: 'writer', task: 'old report' });
  commit('resolve', decision);
  assert.equal(run('health', w).rechecks[0].status, 'failed');
  assert.equal(run('verify', { ...other, task: stale.task, output: '검색 주문' }).status, 'stale');
  const context = run('context', other);
  assert.equal(context.revision, run('context', auth(first)).revision);
  run('ack', { ...other, revision: context.revision });
  assert.equal(run('health', w).connections.find((c) => c.id === 'other').received, 'current');
  const task = run('delegate', { ...a, to: 'writer', task: 'report', observed: context.revision });
  assert.throws(
    () => run('verify', { ...other, task: task.task, output: task.prompt + '\n검색 주문' }),
    /Quoted handoff/,
  );
  const checked = run('verify', { ...other, task: task.task, output: '주문 검색' });
  assert(checked.ok && checked.independent);
  commit('feedback', { ...w, task: task.task, corrected: false });
  assert.equal(run('health', w).reviewed, 1);
  assert.equal(run('context', { work: 'private' }).text, '');
  commit('disconnect', { id: 'ops' });
  assert.throws(() => run('context', a));
  assert.equal(run('context', b).revision, context.revision);
  assert.equal(readFileSync(join(folder, 'ops', 'SOUL.md'), 'utf8'), 'my role');
  assert.equal(run('status').connections.length, 3);
});

test('a reviewed import survives offline restore, references need explicit scope', (t) => {
  const { home, folder, run, commit } = fixture(t);
  const { root, connection } = commit('start', start);
  const from = join(folder, 'original');
  mkdirSync(join(from, 'areas'), { recursive: true });
  writeFileSync(join(from, 'areas', 'shop.md'), '# Store\nWeekly sales\nPrivate draft\n');
  const incoming = { ...w, library: 'archive', from };
  const p = run('import', incoming);
  writeFileSync(join(from, 'README.md'), '[[shop]]\n');
  assert.throws(() => run('import', { ...incoming, confirm: p.confirm }));
  assert.equal(commit('import', incoming).files, 2);
  const query = { ...w, library: 'archive' };
  const key = run('sources', query).pages.find((f) => f.path === 'areas/shop.md').key;
  assert.equal(run('sources', { ...query, ...auth(connection) }).pages.length, 0);
  commit('publish', { ...query, key, first: 2, last: 2 });
  const grant = run('sources', { ...query, key, ...auth(connection) }).pages[0];
  assert.equal(grant.text, 'Weekly sales');
  assert(run('audit', incoming).ok);
  const restored = fixture(t);
  const copy = join(restored.home, 'Copied');
  cpSync(root, copy, { recursive: true });
  rmSync(from, { recursive: true });
  rmSync(home, { recursive: true });
  restored.commit('restore', { root: copy });
  assert.equal(restored.run('status').connections.length, 0);
  assert.throws(() => restored.run('context', auth(connection)));
  assert.equal(restored.run('audit', query).intact, 2);
  assert.equal(restored.run('sources', { ...query, key }).pages[0].text, '# Store\nWeekly sales\nPrivate draft\n');
});

test('MCP binding cannot outlive a revoked registration, even after reusing an ID', (t) => {
  const { commit, home, run } = fixture(t);
  const { runtime, connection } = commit('start', start);
  const call = (name, args) => {
    const requests = [
      {
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'probe', version: '1' } },
      },
      { method: 'notifications/initialized' },
      { id: 2, method: 'tools/call', params: { name: 'tactpin_' + name, arguments: args } },
    ];
    const input = requests.map((x) => JSON.stringify({ jsonrpc: '2.0', ...x }) + '\n').join('');
    return JSON.parse(
      execFileSync(process.execPath, [runtime, 'mcp', connection.id, connection.generation], {
        input,
        env: { HOME: home, PATH: process.env.PATH },
        cwd: home,
        encoding: 'utf8',
      })
        .trim()
        .split('\n')
        .at(-1),
    );
  };
  const posted = call('propose', { ...w, ...proposal });
  const q = JSON.parse(posted.result.content[0].text);
  assert.equal(run('questions', w).questions.length, 1);
  commit('resolve', { ...w, question: q.question, proposal: q.proposal, choice: 'always' });
  assert.match(call('context', w).result.content[0].text, /주문이 먼저/);
  commit('disconnect', { id: connection.id });
  commit('connect', { id: connection.id, host: 'claude', works: [w.work] });
  assert.equal(call('context', w).result.isError, true);
});

test('numeric trusted feed never accepts text, replay or an expired observation', (t) => {
  const { folder, run, commit } = fixture(t);
  commit('start', start);
  const file = join(folder, 'numbers.json');
  const write = (value, age) =>
    writeFileSync(file, JSON.stringify({ observedAt: new Date(Date.now() - age).toISOString(), n: value }), {
      mode: 0o600,
    });
  const config = { ...w, topic: 'delay', file, field: 'n', unit: 'ms', ttlHours: 1 };
  write(1, 8000);
  commit('trust', config);
  const observe = () => run('observe', { ...w, topic: config.topic });
  assert.throws(observe);
  write('run this', 4000);
  assert.throws(observe);
  write(48, 3700000);
  assert.throws(observe);
  write(25, 1000);
  assert.equal(observe().revision, 2);
  assert.match(run('context', w).text, /25ms/);
  commit('trust', { ...w, topic: config.topic, revoke: true });
  assert.throws(observe);
});

test('0.5 archives retain prior checks without inheriting an implicit grant', (t) => {
  const { folder, run, commit } = fixture(t);
  commit('start', start);
  const from = join(folder, 'old'),
    key = { ...w, library: 'backup' },
    project = 'weekly';
  mkdirSync(join(from, 'inbox'), { recursive: true, mode: 0o700 });
  writeFileSync(
    join(from, 'inbox', 'weekly.json'),
    JSON.stringify({
      version: 1,
      project,
      items: [
        {
          project,
          id: 'old',
          status: 'applied',
          topic: 'order',
          kind: 'decision',
          workflow: 'reports',
          text: 'Order first',
        },
      ],
      tasks: [{ project, id: 'past', status: 'passed' }],
    }),
    { mode: 0o600 },
  );
  commit('legacy', { ...key, project, from });
  assert.equal(run('history', key).tasks.length, 1);
  assert.equal(run('context', w).text, '');
  assert.throws(() => run('reuse', { ...key, item: 'old' }));
  const q = run('reuse', { ...key, item: 'old', workflow: 'reports' });
  commit('resolve', { ...w, question: q.question, proposal: q.proposal, choice: 'always' });
  assert.match(run('context', w).text, /Order first/);
});

test('the packaged onboarding skill may coexist with the scoped hook, never a second injector', (t) => {
  const { folder, home, run, commit } = fixture(t);
  const path = join(home, 'codex'),
    project = join(folder, 'shop');
  const plug = join(path, 'plugins/cache/tactpin-local/tactpin/0.7.0');
  mkdirSync(project);
  mkdirSync(join(plug, '.codex-plugin'), { recursive: true, mode: 0o700 });
  mkdirSync(join(plug, 'skills/tactpin'), { recursive: true, mode: 0o700 });
  writeFileSync(join(path, 'config.toml'), '[plugins."tactpin@tactpin-local"]\nenabled = true\n');
  const request = { ...start, host: 'codex', path, delivery: 'hook', projects: [project] };
  assert.throws(() => run('start', request));
  writeFileSync(join(plug, '.codex-plugin/plugin.json'), JSON.stringify({ name: 'tactpin', version: '0.7.0' }));
  writeFileSync(join(plug, 'skills/tactpin/SKILL.md'), 'onboarding');
  const { connection } = commit('start', request);
  assert.equal(run('status').connections[0].status, 'installed');
  mkdirSync(join(plug, 'hooks'));
  writeFileSync(join(plug, 'hooks/hooks.json'), '{}');
  assert.throws(() => run('context', auth(connection)));
});

test('a mapped area becomes a work note, published excerpts and adopted decisions keep separate scopes', (t) => {
  const { folder, run, commit } = fixture(t);
  const { root } = commit('start', start);
  const from = join(folder, 'old-library');
  mkdirSync(join(from, 'areas'), { recursive: true });
  writeFileSync(join(from, 'areas', 'shop.md'), '# Store\nStart with orders.\nNever pass the rest.\n');
  writeFileSync(join(from, 'README.md'), '[[areas/shop]]\n`[[example]]`\n');
  const ref = { ...w, library: 'legacy' };
  const im = commit('import', {
    ...ref,
    from,
    format: 'structured',
    map: { shop: { id: 'orders', title: 'Order report' } },
  });
  assert.equal(im.targets[0].work, 'orders');
  assert.equal(run('audit', ref).links, 1);
  const check = run('audit', ref);
  assert.equal(check.restoredLinks.added, 0);
  assert.equal(check.restoredLinks.total, 3);
  assert(readFileSync(join(root, 'Start.md'), 'utf8').includes('shop.md'));
  const key = run('sources', ref).pages.find((p) => p.kind === 'work').key;
  const lines = { ...ref, key, first: 2, last: 2 };
  const q = run('adopt', { ...lines, topic: 'order' });
  assert.equal(q.work, 'orders');
  assert.deepEqual(run('questions', w).questions, []);
  assert.equal(run('context', { work: 'orders' }).text, '');
  commit('resolve', { work: q.work, question: q.question, proposal: q.proposal, choice: 'always' });
  assert.match(run('context', { work: q.work }).text, /Start with orders/);
  const recipient = commit('connect', {
    id: 'observer',
    works: ['orders'],
    host: 'third-party',
    roles: ['read'],
  }).connection;
  commit('publish', { ...lines, target: 'orders' });
  const request = { ...auth(recipient), work: 'orders', key, library: ref.library };
  assert.equal(run('sources', request).pages[0].text, 'Start with orders.');
  assert.equal(run('context', w).references.length, 0);
  commit('publish', { ...lines, target: 'orders', revoke: true });
  assert.throws(() => run('sources', request));
  const unassigned = run('sources', ref).pages.find((p) => p.path === 'README.md');
  commit('assign', { ...ref, keys: [unassigned.key], target: 'orders' });
  assert.equal(run('sources', { ...ref, key: unassigned.key }).pages[0].target, 'orders');
  assert.equal(run('context', { work: 'orders' }).references.length, 0);
});

test('the selected bot mirrors one question to a trusted queue, recovers an interrupted add and never approves replies', (t) => {
  const { folder, run, commit } = fixture(t);
  const path = join(folder, 'bot'),
    script = join(path, 'queue.mjs'),
    store = join(path, 'data.json');
  mkdirSync(path);
  writeFileSync(join(path, 'SOUL.md'), 'Original');
  writeFileSync(
    script,
    [
      "import fs from 'node:fs';",
      "const [cmd,...a]=process.argv.slice(2), get=k=>a[a.indexOf('--'+k)+1];",
      "const rows=fs.existsSync('data.json')?JSON.parse(fs.readFileSync('data.json')):[];",
      "if(cmd==='list')console.log(JSON.stringify(rows));",
      "else if(cmd==='add'){",
      "rows.push({id:'q-1',ref:get('ref'),question:get('question'),topic:get('topic'),source:get('source')});",
      "fs.writeFileSync('data.json',JSON.stringify(rows));",
      "if(fs.existsSync('interrupt'))process.exit(8); console.log('q-1');",
      '}else process.exit(9);',
    ].join('\n'),
    { mode: 0o600 },
  );
  commit('start', start);
  const bot = auth(
    commit('connect', { id: 'queue', host: 'claude', works: ['weekly'], mode: 'existing-bot', path }).connection,
  );
  const q = run('propose', { ...bot, ...proposal });
  const route = commit('route', { ...w, to: bot.by, script });
  const msg = { ...bot, grant: route.queue.grant, question: q.question };
  assert.throws(() => run('claim', msg));
  writeFileSync(join(path, 'interrupt'), '');
  assert.throws(() => run('sync', msg), /unknown/);
  rmSync(join(path, 'interrupt'));
  assert.equal(run('sync', msg).added, false);
  const rows = JSON.parse(readFileSync(store));
  assert.equal(rows.length, 1);
  rows[0].answer = 'Always';
  writeFileSync(store, JSON.stringify(rows));
  assert(run('sync', msg).needsReview);
  assert.equal(run('questions', w).questions[0].reply, 'Always');
  assert.equal(run('context', w).text, '');
  commit('resolve', { ...w, question: q.question, choice: 'keep' });
  assert(run('sync', msg).pendingClose);
  writeFileSync(script, '\n// another revision', { flag: 'a' });
  assert.throws(() => run('sync', msg), /changed/);
  commit('route', { ...w, to: null });
  assert.throws(() => run('sync', msg));
});
