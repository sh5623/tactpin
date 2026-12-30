import { randomUUID } from 'node:crypto'
import {
  closeSync, constants, fsyncSync, linkSync, lstatSync, mkdirSync, openSync,
  readFileSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

function absolute(value) {
  if (typeof value !== 'string' || !isAbsolute(value) || /[\0\r\n]/.test(value)) {
    throw new Error('Expected an absolute path on a single line')
  }
  return value
}

const quote = value => "'" + value.replaceAll("'", "'\\''") + "'"

export function hookCommand(script, agent) {
  if (agent !== 'claude' && agent !== 'codex') throw new Error('Expected claude or codex')
  const node = quote(absolute(process.execPath))
  const entry = quote(absolute(script))
  // A removed checkout or Node installation must not break an unrelated session.
  return 'if [ -x ' + node + ' ] && [ -f ' + entry + ' ]; then ' +
    node + ' ' + entry + ' hook --agent ' + agent + ' 2>/dev/null || :; fi'
}

function checkDirectories(dir) {
  for (let p = dir; p !== dirname(p); p = dirname(p)) {
    // macOS exposes these system paths through /private.
    if (process.platform === 'darwin' && (p === '/tmp' || p === '/var')) continue
    const stat = lstatSync(p, { throwIfNoEntry: false })
    if (stat && !stat.isDirectory()) throw new Error('Refusing a linked or invalid settings directory: ' + p)
  }
}

function snapshot(file) {
  checkDirectories(dirname(file))
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return null
  if (!stat.isFile() || stat.nlink !== 1) throw new Error('Refusing linked or non-regular settings: ' + file)
  const descriptor = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    return readFileSync(descriptor)
  } finally {
    closeSync(descriptor)
  }
}

// JSON.parse silently drops duplicate keys. Count full string tokens followed by a colon.
function keyCount(text) {
  return [...text.matchAll(/"(?:[^"\\]|\\.)*"\s*(:?)/g)].filter(match => match[1]).length
}

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)

function parse(file, bytes) {
  if (bytes === null) return {}
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    const data = JSON.parse(text)
    if (!record(data) || keyCount(text) !== keyCount(JSON.stringify(data))) throw new Error()
    if ('hooks' in data && !record(data.hooks)) throw new Error()
    const groups = data.hooks?.SessionStart
    if (groups !== undefined && (!Array.isArray(groups) || !groups.every(group =>
      record(group) && Array.isArray(group.hooks) && group.hooks.every(record)))) throw new Error()
    return data
  } catch {
    // Neither parser errors nor diagnostics should echo settings or credentials.
    throw new Error('Invalid settings or duplicate JSON keys. No changes made to ' + file)
  }
}

function write(file, before, after) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  checkDirectories(dirname(file))
  // Exclusive creation doubles as a lock between cooperating installers.
  const temp = file + '.adapter.tmp'
  const fd = openSync(temp, 'wx', 0o600)
  let renamed = false
  try {
    try {
      writeFileSync(fd, after)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    const backup = before === null ? null : file + '.bak-' + randomUUID()
    if (backup) writeFileSync(backup, before, { flag: 'wx', mode: 0o600 })
    if (!isDeepStrictEqual(snapshot(file), before)) throw new Error('Settings changed. Plan again: ' + file)
    if (before === null) {
      linkSync(temp, file) // Fail if another process created the file.
    } else {
      renameSync(temp, file)
      renamed = true
    }
    return { changed: true, backup }
  } finally {
    if (!renamed) unlinkSync(temp)
  }
}

export function profilePath(agent, home, env = {}) {
  absolute(home)
  return agent === 'claude'
    ? join(absolute(env.CLAUDE_CONFIG_DIR || join(home, '.claude')), 'settings.json')
    : join(absolute(env.CODEX_HOME || join(home, '.codex')), 'hooks.json')
}

export function planAdapter({ agent, script, home, env = {}, remove = false }) {
  const command = hookCommand(script, agent)
  const file = profilePath(agent, home, env)
  const group = {
    matcher: '^(startup|resume|clear|compact|fork)$',
    hooks: [{ type: 'command', command, timeout: 5 }],
  }
  const before = snapshot(file)
  const data = parse(file, before)
  const groups = data.hooks?.SessionStart ?? []
  const releases = dirname(dirname(script))
  if (releases.endsWith('/releases') && groups.some(g => g.hooks.some(h =>
    typeof h.command === 'string' && h.command.includes(quote(releases).slice(0, -1) + '/') && h.command !== command))) {
    throw new Error('Another release or command is present. Disconnect it with its original CLI first.')
  }
  const matches = groups.filter(g => g.hooks.some(handler => typeof handler.command === 'string' &&
    (handler.command.includes(quote(script)) || handler.command.includes(script))))
  if (matches.length > 1 || (matches.length === 1 && !isDeepStrictEqual(matches[0], group))) {
    throw new Error('Duplicate or modified SessionStart hook. Review ' + file)
  }
  const present = matches.length === 1
  const status = remove ? (present ? 'remove' : 'absent') : (present ? 'installed' : 'add')
  if (status === 'add') {
    data.hooks ??= {}
    data.hooks.SessionStart = [...groups, group]
  } else if (status === 'remove') {
    data.hooks.SessionStart = groups.filter(g => g !== matches[0])
    if (data.hooks.SessionStart.length === 0) delete data.hooks.SessionStart
    if (Object.keys(data.hooks).length === 0) delete data.hooks
  }
  const change = status === 'add' || status === 'remove'
  const after = change ? Buffer.from(JSON.stringify(data, null, 2) + '\n') : before
  function apply() {
    const current = snapshot(file)
    if (isDeepStrictEqual(current, after)) return { changed: false, backup: null }
    if (!isDeepStrictEqual(current, before)) throw new Error('Settings changed. Plan again: ' + file)
    return write(file, before, after)
  }
  return { file, command, status, apply }
}
