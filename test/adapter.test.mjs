import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, rmSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { hookCommand, planAdapter } from '../src/adapter.mjs'

function setup(t, agent = 'claude') {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'adapter-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const script = join(home, "she'll use $(echo nope) $USER.mjs")
  const options = { agent, home, script, env: {} }
  const plan = opts => planAdapter({ ...options, ...opts })
  const file = join(home, ...(agent === 'claude' ? ['.claude', 'settings.json'] : ['.codex', 'hooks.json']))
  const save = input => {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, typeof input === 'string' ? input : JSON.stringify(input))
  }
  const load = () => JSON.parse(readFileSync(file, 'utf8'))
  return { plan, file, script, home, save, load }
}

for (const agent of ['claude', 'codex']) {
  test(agent + ' installs one synchronous group, even with shell metacharacters in the path', t => {
    const { plan, file, script, home, load } = setup(t, agent)
    const absent = plan({ remove: true })
    assert.equal(absent.status, 'absent')
    assert.deepEqual(absent.apply(), { changed: false, backup: null })
    const add = plan()
    assert.equal(add.file, file)
    assert.equal(add.status, 'add')
    assert.deepEqual(readdirSync(home), [])
    assert.deepEqual(add.apply(), { changed: true, backup: null })
    assert.equal(statSync(file).mode & 0o077, 0)
    assert.equal(add.apply().changed, false)
    assert.equal(plan().status, 'installed')
    assert.equal(plan().apply().changed, false)
    assert.equal(readdirSync(dirname(file)).length, 1)
    const [group] = load().hooks.SessionStart
    assert.equal(group.hooks.length, 1)
    for (const event of ['startup', 'resume', 'clear', 'compact', 'fork']) {
      assert.match(event, new RegExp(group.matcher))
    }
    assert.equal(group.hooks[0].type, 'command')
    assert.equal(group.hooks[0].command, hookCommand(script, agent))
    const run = () => spawnSync('/bin/sh', ['-c', group.hooks[0].command], {
      input: 'test', encoding: 'utf8', cwd: home, env: { HOME: home, PATH: '' },
    })
    const missing = run()
    assert.deepEqual([missing.status, missing.stdout, missing.stderr], [0, '', ''])
    writeFileSync(script, "process.stdin.on('data', data => process.stdout.write(JSON.stringify([data.toString(), ...process.argv.slice(2)])))")
    const result = run()
    assert.equal(result.status, 0)
    assert.deepEqual(JSON.parse(result.stdout), ['test', 'hook', '--agent', agent])
    const remove = plan({ remove: true })
    assert.equal(remove.status, 'remove')
    assert.equal(remove.apply().changed, true)
    assert.deepEqual(load(), {})
    assert.equal(remove.apply().changed, false)
  })

  test(agent + ' preserves unrelated settings and keeps private byte-for-byte backups', t => {
    const { plan, save, load, file } = setup(t, agent)
    const other = { hooks: [{ type: 'command', command: 'echo "hello: world"' }] }
    const original = { theme: 'dark', hooks: { SessionStart: [other], Stop: [other] } }
    const raw = JSON.stringify(original, null, 4)
    save(raw)
    const add = plan()
    assert.equal(readFileSync(file, 'utf8'), raw)
    const first = add.apply()
    assert.equal(readFileSync(first.backup, 'utf8'), raw)
    assert.equal(statSync(first.backup).mode & 0o077, 0)
    const installed = load()
    assert.equal(installed.hooks.SessionStart.length, 2)
    assert.deepEqual(installed.hooks.SessionStart[0], other)
    const second = plan({ remove: true }).apply()
    assert.deepEqual(JSON.parse(readFileSync(second.backup, 'utf8')), installed)
    assert.deepEqual(load(), original)
  })

  test(agent + ' uses profile settings and rejects relative overrides', t => {
    const { plan, home, file } = setup(t, agent)
    const key = agent === 'claude' ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME'
    const override = join(home, 'profile')
    const add = plan({ env: { [key]: override } })
    assert.equal(dirname(add.file), override)
    add.apply()
    assert.equal(existsSync(file), false)
    assert.throws(() => plan({ env: { [key]: 'relative' } }), /absolute path/)
  })
}

test('rejects unknown agents, invalid paths and malformed files without leaking data', t => {
  const { plan, save, file } = setup(t)
  assert.throws(() => plan({ agent: 'invalid' }))
  assert.throws(() => plan({ script: 'relative' }))
  assert.throws(() => plan({ script: '/tools/\ncommand' }))
  const cases = [
    'bad-sensitive-text', '', 'null', '[]', '{"hooks":[]}', '{"hooks":null}',
    '{"hooks":{"SessionStart":{}}}', '{"hooks":{"SessionStart":[{}]}}',
    '{"hooks":{"SessionStart":[{"hooks":[null]}]}}',
    '{"hooks":{},"hooks":{}}', '{"hooks":{"SessionStart":[],"SessionStart":[]}}',
  ]
  for (const input of cases) {
    save(input)
    assert.throws(() => plan(), err => /Invalid settings/.test(err.message) && !err.message.includes('sensitive-text'))
    assert.equal(readFileSync(file, 'utf8'), input)
  }
  assert.equal(readdirSync(dirname(file)).length, 1)
})

test('duplicate or modified commands require manual review for either operation', t => {
  const { plan, load, save } = setup(t)
  plan().apply()
  const group = load().hooks.SessionStart[0]
  for (const groups of [[group, group], [{ ...group, matcher: 'resume' }], [{ hooks: [...group.hooks, ...group.hooks] }]]) {
    save({ hooks: { SessionStart: groups } })
    for (const remove of [false, true]) assert.throws(() => plan({ remove }), /Duplicate or modified/)
    assert.deepEqual(load().hooks.SessionStart, groups)
  }
})

test('refuses stale plans, symlinks, hard links and unsafe parent directories', t => {
  const { plan, file, home, save, load } = setup(t)
  const before = plan()
  save({ theme: 'dark' })
  assert.throws(() => before.apply(), /changed/)
  assert.equal(load().theme, 'dark')
  const fresh = plan()
  const target = join(home, 'target')
  writeFileSync(target, '{}')
  rmSync(file)
  symlinkSync(target, file)
  assert.throws(() => fresh.apply(), /linked/)
  assert.throws(() => plan(), /linked/)
  rmSync(file)
  linkSync(target, file)
  assert.throws(() => plan(), /linked/)
  assert.equal(readFileSync(target, 'utf8'), '{}')
  rmSync(dirname(file), { recursive: true })
  symlinkSync(home, dirname(file))
  assert.throws(() => plan(), /linked/)
  assert.throws(() => fresh.apply(), /linked/)
  assert.deepEqual(readdirSync(home).sort(), ['.claude', 'target'])
})
