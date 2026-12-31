import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { release } from '../src/vault.mjs';

const adapter = new URL('../src/stdio.mjs', import.meta.url);
const rpc = (id, method, params) => ({ jsonrpc: '2.0', id, method, params });
const invoke = (id, action, args) => rpc(id, 'tools/call', { name: 'tactpin_' + action, arguments: args });
const hello = (protocolVersion = '2025-11-25') =>
  rpc(0, 'initialize', { protocolVersion, capabilities: {}, clientInfo: { name: 'stub', version: '1' } });
const initialized = rpc(undefined, 'notifications/initialized');
const ready = [hello(), initialized];

function run(...requests) {
  const script = `
    import { serve } from ${JSON.stringify(adapter.href)};
    let calls = 0;
    await serve((action, input) => {
      calls++;
      if (input.work === 'denied') throw Error('private path /private/example');
      return { action, input, calls };
    });
  `;
  const input = requests.map(q => typeof q === 'string' ? q : JSON.stringify(q)).join('\r\n') + '\n';
  const proc = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    input, encoding: 'utf8', env: {}, timeout: 10000,
  });
  assert.equal(proc.status, 0, proc.stderr);
  assert.equal(proc.stderr, '');
  return proc.stdout.trimEnd().split('\n').map(line => JSON.parse(line));
}

test('MCP negotiates protocol and lists only tools supported by the bound connection API', () => {
  const [start, pong, listing] = run(hello('2025-06-18'), rpc('abc', 'ping'), initialized, rpc(1, 'tools/list'));
  assert.equal(start.result.protocolVersion, '2025-06-18');
  assert.deepEqual(start.result.capabilities, { tools: {} });
  assert.equal(start.result.serverInfo.version, release);
  assert.deepEqual(pong, { jsonrpc: '2.0', id: 'abc', result: {} });
  assert.deepEqual(listing.result.tools.map(t => t.name), [
    'tactpin_context', 'tactpin_propose', 'tactpin_delegate', 'tactpin_verify', 'tactpin_ack', 'tactpin_sources', 'tactpin_health', 'tactpin_capture',
  ]);
  for (const { inputSchema } of listing.result.tools) {
    assert.equal(inputSchema.additionalProperties, false);
    assert.ok(inputSchema.required.includes('work'));
    assert.ok(!Object.hasOwn(inputSchema.properties, 'by'));
  }
  assert.equal(run(hello('future'))[0].result.protocolVersion, '2025-11-25');
});

test('MCP preserves the actual handoff and answer, and never dispatches a notification as a command', () => {
  const samples = [
    ['context', { work: 'desk' }],
    ['propose', { work: 'desk', topic: 'order', text: '주문 우선', source: 'test', checks: { before: [['주문','검색']] } }],
    ['delegate', { work: 'desk', to: 'worker', task: 'report', proposals: ['p'] }],
    ['verify', { work: 'desk', task: 't', output: '주문 2건\n검색 7건\n' }],
    ['health', { work: 'desk' }],
    ['capture', { work: 'desk', text: 'Investigate the retry policy.' }],
  ];
  const rows = run(...ready, invoke(undefined, ...samples[1]), ...samples.map(([a, b], i) => invoke(i + 1, a, b)));
  assert.equal(rows.length, 1 + samples.length);
  samples.forEach(([action, input], index) => {
    const row = rows[index + 1];
    assert.equal(row.id, index + 1);
    assert.deepEqual(JSON.parse(row.result.content[0].text), { action, input, calls: index + 1 });
  });
});

test('MCP denies authority changes, malformed checks, owner-only tools and calls before initialization', () => {
  const work = 'desk';
  const call = invoke(7, 'context', { work });
  const invalid = [
    invoke(2, 'resolve', { work }), invoke(3, 'connect', { work }),
    invoke(4, 'context', { work, by: 'owner' }), invoke(5, 'context', { work, generation: 'fake' }),
    invoke(6, 'context', { work, confirm: 'fake' }),
    invoke(7, 'delegate', { work, task: 'write', to: 'x', retain: true }),
    invoke(8, 'propose', { work, topic: 'abc', text: 'new', checks: { bad: 'x' } }),
    invoke(9, 'verify', { work, task: 't', output: {} }),
    invoke(10, 'context', JSON.parse('{"work":"desk","__proto__":{}}')),
  ];
  const rows = run(call, hello(), call, initialized, ...invalid, call);
  assert.equal(rows[0].error.code, -32002);
  assert.equal(rows[2].error.code, -32002);
  assert.ok(rows.slice(3, -1).every(row => row.error.code === -32602));
  assert.equal(JSON.parse(rows.at(-1).result.content[0].text).calls, 1);
});

test('MCP recovers from oversized, corrupt and unsupported inputs and withholds exception details', () => {
  const [, large, broken, batch, unsupported, rejected, pong] = run(...ready,
    'x'.repeat(1024 * 1024 + 1), '{', [], rpc(9, 'admin'), invoke(10, 'context', { work: 'denied' }), rpc(11, 'ping'));
  assert.deepEqual([large, broken, batch, unsupported].map(r => r.error.code), [-32600, -32700, -32600, -32601]);
  assert.equal(rejected.result.isError, true);
  assert.doesNotMatch(JSON.stringify(rejected), /private path|private\/example/);
  assert.equal(pong.id, 11);
});

test('both plugin manifests ship one shared onboarding skill', () => {
  const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const claude = JSON.parse(read('.claude-plugin/plugin.json'));
  const codex = JSON.parse(read('.codex-plugin/plugin.json'));
  assert.equal(claude.name, 'tactpin');
  assert.equal(claude.version, release);
  assert.equal(claude.version, codex.version);
  for (const path of ['SKILL.md', codex.onboardingSkill, 'INSTALL.md', 'docs/personal.ko.md']) {
    const heading = read(path).split('\n').find(line => line.startsWith('# '));
    assert.equal(heading?.match(/Tactpin (\d+\.\d+\.\d+)(?![.\d])/u)?.[1], release, path);
  }
  assert.equal(codex.onboardingSkill, codex.skills + 'tactpin/SKILL.md');
  assert.match(read(codex.onboardingSkill), /^---\nname: tactpin\n/);
});
