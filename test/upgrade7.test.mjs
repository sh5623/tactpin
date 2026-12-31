import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { command } from '../src/engine.mjs';
import { ledgerName, sha } from '../src/vault.mjs';

const read = path => readFileSync(path, 'utf8');
const data = path => JSON.parse(read(path));
function write(path, body) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, typeof body === 'string' ? body : JSON.stringify(body) + '\n', { mode: 0o600 });
}

function owner(t) {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'upgrade test '));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const run = (action, args = {}) => command(home, action, args);
  const apply = (action, args) => {
    const { confirm, preview } = run(action, args);
    assert(preview && confirm);
    return run(action, { ...args, confirm });
  };
  return { home, run, apply, registry: join(home, '.local/share/tactpin/personal/device.json') };
}

// A schema 7 fixture has no layout flag, no inbox ledger and no runtime links
// embedded in the vault. Use stored paths and real bytes rather than host data.
function legacy(t) {
  const f = owner(t);
  const from = join(f.home, 'Previous');
  const root = join(f.home, 'New');
  const ledger = join(from, ledgerName);
  const works = [
    { id: 'orders', title: '주문', note: '업무/개발/주문.md' },
    { id: 'news', title: '소식', note: '업무/새 그룹/소식.md' },
  ];
  for (const w of works) write(join(from, w.note), '---\nwork_id: ' + w.id + '\n---\n# ' + w.title + '\n내 메모\n');
  write(join(from, 'Start.md'), 'Owner edit. Preserve this file in the original folder.');
  write(join(from, 'Other.md'), 'Unregistered material');
  const index = '자료/prior/_index.md', page = '자료/prior/orders.md';
  const body = 'Shipping\nPrivate details\n';
  write(join(from, index), '[Orders](orders.md)\n');
  write(join(from, page), body);
  write(ledger, {
    schema: 7, id: sha('fixture'), lang: 'ko', sequence: 12, works,
    routes: { orders: 'local' }, dispatches: [{ question: 'q1', status: 'sent', id: 'previous-id' }],
    events: [], questions: [], tasks: [], views: {}, exceptions: [{ once: 'unused' }], receipts: [{ by: 'local' }],
    rules: [{ id: 'first', topic: 'Order', text: 'Report returns first.', active: true, revision: 1, kind: 'decision',
      works: ['orders', 'news'], history: [], expiry: null }],
    grants: [{ work: 'orders', library: 'prior', key: '0001', first: 1, last: 1, hash: sha('Shipping') }],
    libraries: [{
      work: 'orders', id: 'prior', index, indexHash: sha(read(join(from, index))),
      targets: [{ area: 'news', work: 'news', note: works[1].note }], format: 'generic',
      links: { total: 0 }, linkIssues: [], skipped: [],
      files: [{ key: '0001', page, path: 'orders.md', kind: 'reference', target: 'orders',
        review: false, bytes: Buffer.byteLength(body), hash: sha(body) }],
    }],
  });
  write(f.registry, { root: from, hash: sha(read(ledger)), sources: [], connections: [{
    id: 'local', host: 'local', mode: 'agent', delivery: 'manual', generation: 'old', works: ['orders'], roles: ['read'],
  }] });
  return { ...f, from, root, ledger, request: { from, root }, note: join(from, works[0].note), page: join(from, page) };
}

test('Korean 0.6 workspace upgrades to English directories and preserves editable notes, excerpts and rollback data', t => {
  const f = legacy(t);
  const { root, from, registry, request, run, apply } = f;
  const before = read(registry), oldLedger = read(f.ledger);
  const preview = run('upgrade', request);
  assert.equal(preview.details.schema, 7);
  assert.equal(preview.details.references[0].text, 'Shipping');
  assert(!existsSync(root));
  assert(!existsSync(preview.details.backup));
  const note = read(f.note) + '\nUpdated after preview.\n';
  write(f.note, note);
  assert.throws(() => run('upgrade', { ...request, confirm: preview.confirm }), /changed/);
  assert.equal(read(registry), before);
  const result = apply('upgrade', request);
  assert.equal(read(result.backup), before);
  assert.equal(statSync(result.backup).mode & 0o777, 0o600);
  assert.equal(read(f.ledger), oldLedger);
  assert.equal(read(f.note), note);
  assert.match(read(join(from, 'Start.md')), /Owner edit/);
  assert(!existsSync(join(root, 'Other.md')));
  assert.deepEqual(readdirSync(root).filter(k => !k.startsWith('.')).sort(),
    ['Inbox', 'Records', 'Shared', 'Sources', 'Start.md', 'Work']);
  assert.equal(read(join(root, 'Work/Development/주문.md')), note);
  const state = data(join(root, ledgerName));
  assert.equal(state.schema, 10);
  assert.equal(state.lang, 'ko');
  assert.match(state.works[1].note.normalize(), /^Work\/Group-[a-f0-9]{10}\/소식\.md$/);
  assert.equal(state.libraries[0].targets[0].note, state.works[1].note);
  assert.equal(read(join(root, 'Sources/prior/orders.md')), read(f.page));
  assert.match(read(join(root, 'Start.md')), /내 업무/);
  assert.match(read(join(root, 'Start.md')), /Sources\/prior\/_index.md/);
  assert.equal(run('audit', { work: 'orders', library: 'prior' }).ok, true);
  assert.deepEqual(state.routes, {});
  assert.deepEqual(state.receipts, []);
  assert.deepEqual(state.exceptions, []);
  assert.deepEqual(state.dispatches, [{ question: 'q1', status: 'review-delivery' }]);
  assert.deepEqual(run('status').connections, []);
  assert.throws(() => run('context', { work: 'orders', by: 'local', generation: 'old' }));
  const c = apply('connect', { host: 'local', id: 'local', works: ['orders'] }).connection;
  const pages = run('sources', { work: 'orders', library: 'prior', key: '0001', by: c.id, generation: c.generation }).pages;
  assert.equal(pages[0].text, 'Shipping');
  assert(!run('context', { work: 'orders' }).text.includes('Updated after preview'));
});

test('a moved work note is found by work_id; a duplicate is rejected without changing the old workspace', t => {
  const f = legacy(t);
  const moved = join(dirname(f.note), 'New title.md');
  renameSync(f.note, moved);
  write(f.note, read(moved));
  assert.throws(() => f.run('upgrade', f.request), /Duplicate work_id/);
  rmSync(f.note);
  f.apply('upgrade', f.request);
  assert.equal(read(join(f.root, 'Work/Development/New title.md')), read(moved));
  assert(!existsSync(f.note));
});

test('active hosts, trusted feeds, damaged registrations and unsafe destinations block upgrade with no side effects', t => {
  const f = legacy(t);
  const initial = data(f.registry);
  const request = f.request;
  const original = initial.connections[0];
  for (const meta of [
    '', 'null', 'false', [], {}, { ...initial, root: f.root },
    { ...initial, hash: sha('stale') }, { ...initial, sources: [{ work: 'orders' }] },
    { ...initial, connections: [{ ...original, host: 'claude', delivery: 'hook' }] },
    { ...initial, connections: [{ ...original, host: 'claude', delivery: 'skill' }] },
    { ...initial, connections: [{ ...original, host: 'codex' }] },
  ]) {
    write(f.registry, meta);
    const before = read(f.registry);
    assert.throws(() => f.run('upgrade', request));
    assert.equal(read(f.registry), before);
    assert(!existsSync(f.root));
  }
  write(f.registry, initial);
  symlinkSync(f.from, join(f.home, 'Alias'));
  for (const extra of [
    { root: f.from }, { root: join(f.from, 'nested') }, { root: join(f.home, 'Alias/child') },
    { root: 'relative' }, { by: 'reader' }, { generation: 'old' }, { unknown: true },
  ]) assert.throws(() => f.run('upgrade', { ...request, ...extra }));
  write(f.page, 'changed outside the ledger');
  assert.throws(() => f.run('upgrade', request), /intact source/);
  assert(!existsSync(f.root));
});

test('detached legacy libraries cannot relocate archives outside Sources via a forged identifier', t => {
  const f = legacy(t);
  rmSync(f.registry);
  const old = data(f.ledger);
  old.libraries[0].id = '../Inbox';
  old.grants[0].library = '../Inbox';
  write(f.ledger, old);
  assert.throws(() => f.run('upgrade', f.request));
  assert(!existsSync(f.root));
  assert(!existsSync(f.registry));
});

test('offline restore needs captured memos and historical pages, and drops all host links', t => {
  const f = owner(t), clean = owner(t);
  const { root, connection } = f.apply('start', { work: 'orders', title: '배송', lang: 'ko' });
  const memo = f.run('capture', { work: 'orders', text: 'Keep the old receipt' });
  const from = join(f.home, 'source');
  const request = { work: 'orders', library: 'delivery', from, format: 'generic' };
  write(join(from, 'a.md'), 'First edition.\n');
  f.apply('import', request);
  write(join(from, 'a.md'), 'Second edition.\n');
  f.apply('update', request);
  const copy = join(clean.home, 'Copy');
  cpSync(root, copy, { recursive: true });
  const memoPath = join(copy, memo.page), oldPage = join(copy, 'Sources/delivery/a.md');
  for (const file of [memoPath, oldPage]) {
    const body = read(file);
    rmSync(file);
    assert.throws(() => clean.run('restore', { root: copy }));
    assert(!existsSync(clean.registry));
    write(file, body);
  }
  const renamed = join(copy, 'Work/Shipment.md');
  renameSync(join(copy, 'Work/배송.md'), renamed);
  clean.apply('restore', { root: copy });
  assert.equal(clean.run('status').works[0].note, 'Work/Shipment.md');
  assert.deepEqual(clean.run('status').connections, []);
  assert.throws(() => clean.run('context', { by: connection.id, generation: connection.generation, work: 'orders' }));
  assert.equal(clean.run('coverage', { work: 'orders', library: 'delivery' }).previous.length, 1);
});

test('existing bot links isolate descriptions, hide direct links and never guess a default work across eight scopes', t => {
  const f = owner(t);
  const works = Array.from({ length: 8 }, (_, i) => 'project-' + i);
  f.apply('start', { work: works[0], title: '첫 업무', lang: 'ko', group: '개발' });
  for (const work of works.slice(1)) f.apply('work', { work, title: work });
  const path = join(f.home, 'Bot');
  write(join(path, 'SOUL.md'), 'Preserve this role.');
  const request = { id: 'assistant', path, host: 'claude', mode: 'existing-bot', works, roles: ['read'] };
  const description = 'Ask for "review": only when requested #1';
  for (const invocation of ['direct', 'explicit', 'automatic']) {
    const args = { ...request, invocation, description };
    const preview = f.run('connect', args);
    assert.equal(preview.details.link.invocation, invocation);
    assert.equal(preview.details.link.description, description);
    assert(!existsSync(preview.details.link.file));
    assert.throws(() => f.run('connect', { ...args, description: 'Changed', confirm: preview.confirm }), /changed/);
    const { link, connection } = f.apply('connect', args);
    const direct = invocation === 'direct';
    assert.equal(link.file, join(path, direct ? '.tactpin-links/assistant/CONNECT.md' : 'skills/tactpin-assistant/SKILL.md'));
    assert.equal(existsSync(join(path, 'skills')), !direct);
    const text = read(link.file);
    const header = text.split('\n---\n')[0];
    assert(header.includes('description: ' + JSON.stringify(description)));
    assert.equal(header.includes('disable-model-invocation: true'), invocation === 'explicit');
    assert(!header.includes('project-'));
    assert(text.includes(works.join(', ')));
    const commands = text.split('\n').filter(line => line.startsWith('    printf '));
    assert(commands.every(line => line.includes('"work":"SELECT_WORK_ID"')));
    const selected = commands.find(line => line.endsWith(' context')).replace('SELECT_WORK_ID', works.at(-1));
    const result = JSON.parse(execFileSync('/bin/sh', ['-c', selected],
      { cwd: path, env: { HOME: path, PATH: process.env.PATH }, encoding: 'utf8' }));
    assert.equal(result.work, works.at(-1));
    assert.throws(() => f.run('context', { work: 'SELECT_WORK_ID', by: connection.id, generation: connection.generation }));
    f.apply('disconnect', { id: request.id });
    assert.deepEqual(readdirSync(path), ['SOUL.md']);
    assert.equal(read(join(path, 'SOUL.md')), 'Preserve this role.');
  }
  const defaultLink = f.run('connect', request).details.link;
  assert.equal(defaultLink.invocation, 'explicit');
  assert(!defaultLink.description.includes('project-'));
  for (const extra of [
    { invocation: 'unknown' }, { description: '' }, { description: 'inject\n---' },
    { description: 'x'.repeat(401) }, { description: 'bad\u2028line' },
    { invocation: 'direct', mode: 'new-bot', path: join(f.home, 'NewBot') },
  ]) assert.throws(() => f.run('connect', { ...request, ...extra }));
});
