import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, rmSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { hookCommand, nodeCommand, planAdapter } from '../src/adapter.mjs'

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
  test(agent + ' installs one synchronous group per event, even with shell metacharacters in the path', t => {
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
    const subagents = load().hooks.SubagentStart
    if (agent === 'claude') {
      assert.equal(subagents.length, 1)
      assert.deepEqual(subagents[0].hooks, group.hooks)
      for (const type of ['general-purpose', 'claude']) assert.match(type, new RegExp(subagents[0].matcher))
    } else assert.equal(subagents, undefined)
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
    const original = { theme: 'dark', hooks: { SessionStart: [other], Stop: [other], SubagentStart: [other] } }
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
    assert.equal(installed.hooks.SubagentStart.length, agent === 'claude' ? 2 : 1)
    assert.deepEqual(installed.hooks.SubagentStart[0], other)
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
    '{"hooks":{"SubagentStart":[{"hooks":[{"type":"command","command":{} }]}]}}',
    '{"hooks":{"SubagentStart":[{"matcher":0,"hooks":[]}]}}',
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

test('a partially removed, duplicated or edited Claude pair cannot be adopted', t => {
  const { plan, save, load } = setup(t)
  plan().apply()
  const { SessionStart, SubagentStart } = load().hooks
  for (const hooks of [
    { SessionStart },
    { SubagentStart },
    { SessionStart, SubagentStart: [...SubagentStart, ...SubagentStart] },
    { SessionStart, SubagentStart: [{ ...SubagentStart[0], matcher: '.*' }] },
  ]) {
    save({ hooks })
    for (const remove of [false, true]) assert.throws(() => plan({ remove }), /Incomplete|Duplicate or modified/)
    assert.deepEqual(load().hooks, hooks)
  }
})

test('project-local Claude hooks scope only the child command to a safely quoted private profile', t => {
  const { home, plan, script, save, file } = setup(t)
  const isolated = join(home, "space ' $USER $(printf inside) home")
  const config = join(isolated, "the 'custom' settings $HOME")
  const localRoot = join(home, 'project')
  const options = { home: isolated, localRoot, env: { CLAUDE_CONFIG_DIR: config } }
  save({ theme: 'original' })
  mkdirSync(localRoot)
  const add = plan(options)
  assert.equal(add.profile, join(config, 'settings.json'))
  assert.equal(add.file, join(localRoot, '.claude/settings.local.json'))
  assert.deepEqual(readdirSync(localRoot), [])
  assert.equal(add.status, 'add')
  assert.deepEqual(add.apply(), { changed: true, backup: null })
  assert.equal(plan(options).status, 'installed')
  assert.equal(plan(options).apply().changed, false)
  const { hooks } = JSON.parse(readFileSync(add.file, 'utf8'))
  writeFileSync(script, 'process.stdout.write(JSON.stringify([process.env.HOME, process.env.CLAUDE_CONFIG_DIR, ...process.argv.slice(2)]))')
  for (const event of ['SessionStart', 'SubagentStart']) {
    const cmd = hooks[event][0].hooks[0].command
    assert.equal(cmd, add.command)
    const child = spawnSync('/bin/sh', ['-c', cmd], {
      encoding: 'utf8', cwd: localRoot, env: { PATH: '', HOME: home, CLAUDE_CONFIG_DIR: join(home, 'other') },
    })
    assert.equal(child.status, 0)
    assert.deepEqual(JSON.parse(child.stdout), [isolated, config, 'hook', '--agent', 'claude'])
  }
  assert.equal(existsSync(add.profile), false)
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { theme: 'original' })
  assert.throws(() => plan({ ...options, home }), /modified|command/)
  const removal = plan({ ...options, remove: true }).apply()
  assert.equal(dirname(removal.backup), join(isolated, '.tactpin/backups'))
  assert.deepEqual(JSON.parse(readFileSync(add.file, 'utf8')), {})
  assert.deepEqual(readdirSync(dirname(add.file)), ['settings.local.json'])
  assert.equal(plan({ ...options, remove: true }).status, 'absent')
})

test('local edits preserve other hooks, keep private backups outside Git, and avoid unsafe paths', t => {
  const { plan, home, file } = setup(t)
  const localRoot = join(home, 'root')
  const localFile = join(localRoot, '.claude/settings.local.json')
  const foreign = { hooks: [{ type: 'command', command: 'echo ok' }] }
  const raw = JSON.stringify({ extra: 1, hooks: { SubagentStart: [foreign] } }, null, 4)
  mkdirSync(dirname(localFile), { recursive: true })
  writeFileSync(localFile, raw)
  const add = plan({ localRoot })
  assert.equal(add.profile, file)
  const backup = add.apply().backup
  assert.equal(readFileSync(backup, 'utf8'), raw)
  assert.equal(statSync(backup).mode & 0o077, 0)
  assert.deepEqual(readdirSync(dirname(localFile)), ['settings.local.json'])
  assert.equal(existsSync(file), false)
  const current = JSON.parse(readFileSync(localFile, 'utf8'))
  current.afterInstall = true
  writeFileSync(localFile, JSON.stringify(current))
  plan({ localRoot, remove: true }).apply()
  assert.deepEqual(JSON.parse(readFileSync(localFile, 'utf8')), { ...JSON.parse(raw), afterInstall: true })
  const outside = join(home, 'other')
  mkdirSync(outside)
  rmSync(dirname(backup), { recursive: true })
  symlinkSync(outside, dirname(backup))
  assert.throws(() => plan({ localRoot }).apply(), /linked/)
  assert.deepEqual(readdirSync(outside), [])
  assert.throws(() => plan({ localRoot: '../relative' }), /absolute path/)
  assert.throws(() => plan({ localRoot, agent: 'codex' }), /require Claude/)
})

test('a prior-release hook in either event conflicts with installation and removal', t => {
  const { home, save, plan } = setup(t)
  const script = join(home, '.local/share/tactpin/releases/new/cli.mjs')
  const command = hookCommand(script.replace('/new/', '/old/'), 'claude')
  for (const event of ['SessionStart', 'SubagentStart']) {
    save({ hooks: { [event]: [{ hooks: [{ type: 'command', command }] }] } })
    for (const remove of [false, true]) assert.throws(() => plan({ script, remove }), /Another release/)
  }
})


test('Node relocation keeps both the saved hook and scheduled command working', t => {
  const { home, plan, script, load } = setup(t)
  const original = join(home, 'first node')
  const moved = join(home, "new node's location")
  const project = join(home, 'project')
  const output = join(project, 'local-node-ran')
  const fake = join(project, 'bin', 'node')
  for (const dir of [original, moved, join(project, '.git'), dirname(fake)]) mkdirSync(dir, { recursive: true })
  symlinkSync(process.execPath, join(original, 'node'))
  writeFileSync(fake, '#!/bin/sh\necho failure >local-node-ran\nexit 42\n', { mode: 0o700 })
  writeFileSync(script, "console.log(JSON.stringify(process.argv.slice(2)))")
  plan().apply()
  const saved = load().hooks.SessionStart[0].hooks[0].command
  const scheduled = 'HOME=' + "'" + home + "' " + nodeCommand(script) + ' interview --sync'
  const invoke = (cmd, dir) => {
    const env = { HOME: home, PATH: ['.', 'bin', dirname(fake), dir].join(':') }
    const result = spawnSync('/bin/sh', ['-c', cmd], { cwd: project, env, encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout)
  }
  assert.deepEqual(invoke(saved, original), ['hook', '--agent', 'claude'])
  rmSync(original, { recursive: true })
  symlinkSync(process.execPath, join(moved, 'node'))
  assert.deepEqual(invoke(saved, moved), ['hook', '--agent', 'claude'])
  assert.deepEqual(invoke(scheduled, moved), ['interview', '--sync'])
  assert(!existsSync(output))
  assert.equal(plan().status, 'installed')
  assert.equal(plan({ remove: true }).apply().changed, true)
})

test('legacy disconnect recognizes the exact pinned v0.4 hook without launching the missing Node', t => {
  const { home, plan, save, load } = setup(t)
  const old = join(home, '.local/share/tactpin/releases/0.4.0/cli.mjs')
  const script = join(home, '.local/share/tactpin/releases/0.5.0/cli.mjs')
  const previousNode = join(home, "owner's version", 'node')
  const q = value => "'" + value.replaceAll("'", "'\\''") + "'"
  const node = q(previousNode)
  const legacy = 'if [ -x ' + node + ' ] && [ -f ' + q(old) + ' ]; then ' + node + ' ' + q(old) +
    ' hook --agent claude 2>/dev/null || :; fi'
  const make = (command, second = command) => ({
    theme: 'dark', hooks: {
      SessionStart: [{ matcher: '^(startup|resume|clear|compact|fork)$', hooks: [{ type: 'command', command, timeout: 5 }] }],
      SubagentStart: [{ matcher: '^(general-purpose|claude)$', hooks: [{ type: 'command', command: second, timeout: 5 }] }],
    },
  })
  for (const doc of [make(legacy + ' && id'), make(legacy.replaceAll(node, "'/bogus/sh'")),
    make(legacy, legacy.replaceAll(node, "'/different/node'")), make(legacy.replaceAll('0.4.0', '0.3.0')),
    make(legacy.replaceAll(node, "'/fake/node' || : '"))]) {
    save(doc)
    assert.throws(() => plan({ script, remove: true, allowLegacy: true }))
    assert.deepEqual(load(), doc)
  }
  save(make(legacy))
  assert.throws(() => plan({ script, allowLegacy: true }))
  assert.throws(() => plan({ script, remove: true }))
  const remove = plan({ script, remove: true, allowLegacy: true })
  assert.equal(remove.status, 'remove')
  assert.equal(remove.apply().changed, true)
  assert.deepEqual(load(), { theme: 'dark' })
})

test('an explicit v0.4 local removal verifies original HOME and profile as a pair', t => {
  const { home, plan } = setup(t)
  const legacyPath = join(home, '.local/share/tactpin/releases/0.4.0/cli.mjs')
  const script = join(home, '.local/share/tactpin/releases/0.5.0/cli.mjs')
  const localRoot = join(home, 'app')
  const profile = join(home, 'profile')
  const active = { script, localRoot, env: { CLAUDE_CONFIG_DIR: profile } }
  const saved = plan(active)
  saved.apply()
  const doc = JSON.parse(readFileSync(saved.file, 'utf8'))
  const local = 'export TACTPIN_CALLER_CONFIG="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"; ' +
    "export HOME='" + home + "' CLAUDE_CONFIG_DIR='" + profile + "'; "
  const cmd = local + "if [ -x '/old/bin/node' ] && [ -f '" + legacyPath + "' ]; then '/old/bin/node' '" +
    legacyPath + "' hook --agent claude 2>/dev/null || :; fi"
  for (const event of Object.values(doc.hooks)) event[0].hooks[0].command = cmd
  writeFileSync(saved.file, JSON.stringify(doc))
  assert.throws(() => plan({ ...active, env: {}, remove: true, allowLegacy: true }))
  const removal = plan({ ...active, remove: true, allowLegacy: true })
  assert.equal(removal.apply().changed, true)
  assert.deepEqual(JSON.parse(readFileSync(saved.file, 'utf8')), {})
})

test('Node installed by a version manager with its own Git metadata stays reachable', t => {
  const { home, script } = setup(t)
  const bin = join(home, '.nvm/versions/node/v20/bin')
  mkdirSync(bin, { recursive: true })
  mkdirSync(join(home, '.nvm/.git'))
  writeFileSync(script, 'console.log(process.env.SELECTED_NODE)')
  writeFileSync(join(bin, 'node'), '#!/bin/sh\nexport SELECTED_NODE=version-manager\nexec ' +
    "'" + process.execPath.replaceAll("'", "'\\''") + "' " + '"$@"\n', { mode: 0o700 })
  const res = spawnSync('/bin/sh', ['-c', nodeCommand(script)], {
    env: { HOME: home, PATH: bin }, cwd: home, encoding: 'utf8',
  })
  assert.equal(res.status, 0, res.stderr)
  assert.equal(res.stdout.trim(), 'version-manager')
})
