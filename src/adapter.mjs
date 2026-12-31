import { randomUUID } from 'node:crypto'
import {
  closeSync, constants, fsyncSync, linkSync, lstatSync, mkdirSync, openSync,
  readFileSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { name } from './identity.mjs'

function absolute(value) {
  if (typeof value !== 'string' || !isAbsolute(value) || /[\0\r\n]/.test(value)) {
    throw new Error('Expected an absolute path on a single line')
  }
  return value
}

const quote = value => "'" + value.replaceAll("'", "'\\''") + "'"

// Use the same command after a Node upgrade. Resolve only absolute PATH
// entries, skip the checkout and package binaries, and pass all input as argv.
// This shell wrapper runs with the caller's approved PATH. Schedulers can use
// standard system locations even if they start with an empty PATH.
const findNode = [
  'set -f; IFS=:; for d in $PATH /opt/homebrew/bin /usr/local/bin /usr/bin; do',
  'case "$d" in /*) ;; *) continue ;; esac;',
  '[ -f "$d/node" ] && [ -x "$d/node" ] || continue;',
  'p=$(CDPATH= cd -P "$d" 2>/dev/null && pwd -P) || continue;',
  // Homebrew itself can be a Git checkout.
  'case "$p" in /opt/homebrew/bin|/usr/local/bin|/usr/bin) exec "$d/node" "$@" ;; esac;',
  'case "$p/" in */node_modules/*|*/.git/*) continue ;; esac;',
  'while [ -n "$p" ] && [ "$p" != / ]; do',
  // nvm and asdf can be checked out as Git repositories. An inner checkout
  // is still rejected before the walk reaches either version manager root.
  'case "$p" in "$HOME/.nvm"|"$HOME/.asdf") break ;; esac;',
  '[ ! -e "$p/.git" ] || continue 2; p=${p%/*}; done;',
  'exec "$d/node" "$@"; done; echo "Tactpin needs Node 20+ on a trusted PATH" >&2; exit 127',
].join(' ')

export function nodeCommand(script) {
  return '/bin/sh -c ' + quote(findNode) + ' tactpin-node ' + quote(absolute(script))
}

export function hookCommand(script, agent) {
  if (agent !== 'claude' && agent !== 'codex') throw new Error('Expected claude or codex')
  // A removed checkout or Node installation must not break an unrelated session.
  return 'if [ -f ' + quote(absolute(script)) + ' ]; then ' + nodeCommand(script) +
    ' hook --agent ' + agent + ' 2>/dev/null || :; fi'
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
const nonempty = value => typeof value === 'string' && value.trim().length > 0
const handler = h => record(h) && nonempty(h.type) && (h.type !== 'command' || nonempty(h.command))
const validGroup = group => record(group) && (!('matcher' in group) || typeof group.matcher === 'string') &&
  Array.isArray(group.hooks) && group.hooks.every(handler)

function parse(file, bytes) {
  if (bytes === null) return {}
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    const data = JSON.parse(text)
    if (!record(data) || keyCount(text) !== keyCount(JSON.stringify(data))) throw new Error()
    if ('hooks' in data && !record(data.hooks)) throw new Error()
    for (const event of ['SessionStart', 'SubagentStart']) {
      const groups = data.hooks?.[event]
      if (groups !== undefined && (!Array.isArray(groups) || !groups.every(validGroup))) throw new Error()
    }
    return data
  } catch {
    // Neither parser errors nor diagnostics should echo settings or credentials.
    throw new Error('Invalid settings or duplicate JSON keys. No changes made to ' + file)
  }
}

function write(file, before, after, backupDir) {
  checkDirectories(dirname(file))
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
    // Local settings may contain unrelated private configuration. Never place
    // their backups inside the checkout where a Git add could pick them up.
    if (backupDir && before !== null) {
      checkDirectories(backupDir)
      mkdirSync(backupDir, { recursive: true, mode: 0o700 })
      checkDirectories(backupDir)
    }
    const prefix = backupDir ? join(backupDir, 'settings.local.json') : file
    const backup = before === null ? null : prefix + '.bak-' + randomUUID()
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

// The local command runs the installed engine with the selected owner's data.
// Keep the caller's profile path for a second, read-only collision check.
function scopePrefix({ home, profile, local }) {
  return local
    ? 'export TACTPIN_CALLER_CONFIG="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"; ' +
      'export HOME=' + quote(absolute(home)) + ' CLAUDE_CONFIG_DIR=' + quote(dirname(absolute(profile))) + '; '
    : ''
}

export function adapterCommand(options) {
  return scopePrefix(options) + hookCommand(options.script, options.agent)
}

// v0.4 embedded its absolute Node path twice. During an approved legacy
// disconnect, recognize only the precise old command and event pair. Never
// execute this historical text, or relax the matcher for normal installations.
function legacyHook(command, opts, entry) {
  const prefix = scopePrefix(opts) + 'if [ -x '
  if (typeof command !== 'string' || !command.startsWith(prefix)) return false
  const boundary = command.indexOf(' ] && [ -f ', prefix.length)
  if (boundary === -1) return false
  const encoded = command.slice(prefix.length, boundary)
  const path = encoded.slice(1, -1).replaceAll("'\\''", "'")
  if (!isAbsolute(path) || path !== resolve(path) || /[\x00-\x1f\x7f]/.test(path) ||
      !/^node(?:js|[-.][\w.-]+)?$/.test(basename(path)) || encoded !== quote(path)) return false
  const script = quote(entry)
  return command === prefix + encoded + ' ] && [ -f ' + script + ' ]; then ' + encoded + ' ' + script +
    ' hook --agent ' + opts.agent + ' 2>/dev/null || :; fi'
}

export function planAdapter({ agent, script, home, env = {}, remove = false, localRoot, allowLegacy = false, original }) {
  const local = localRoot !== undefined
  if (local && agent !== 'claude') throw new Error('Project-local hooks require Claude Code')
  const profile = profilePath(agent, home, env)
  const file = local ? join(absolute(localRoot), '.claude', 'settings.local.json') : profile
  const opts = { agent, script, home, profile, local }
  let command = adapterCommand(opts)
  const events = { SessionStart: '^(startup|resume|clear|compact|fork)$' }
  if (agent === 'claude') events.SubagentStart = '^(general-purpose|claude)$'
  const backupDir = local ? join(home, '.' + name, 'backups') : undefined
  const before = snapshot(file)
  const data = parse(file, before)
  if (remove && allowLegacy) {
    const old = join(home, '.local', 'share', name, 'releases', '0.4.0', 'cli.mjs')
    const matched = data.hooks?.SessionStart?.flatMap(g => g.hooks)
      .find(h => legacyHook(h.command, opts, old))
    if (matched) {
      script = old
      command = matched.command
    }
  }
  const releases = dirname(dirname(script))
  const previous = h => typeof h.command === 'string' && h.command !== command && (
    h.command.includes('/.local/share/' + name + '/releases/') ||
    (releases.endsWith('/releases') && h.command.includes(quote(releases).slice(0, -1) + '/')))
  const actions = Object.entries(events).map(([event, matcher]) => {
    const groups = data.hooks?.[event] ?? []
    const group = { matcher, hooks: [{ type: 'command', command, timeout: 5 }] }
    if (groups.some(g => g.hooks.some(previous))) {
      throw new Error('Another release or command is present. Disconnect it with its original CLI first.')
    }
    const matches = groups.filter(g => g.hooks.some(h => typeof h.command === 'string' &&
      (h.command.includes(quote(script)) || h.command.includes(script))))
    if (matches.length > 1 || (matches.length === 1 && !isDeepStrictEqual(matches[0], group))) {
      throw new Error('Duplicate or modified ' + event + ' hook. Review ' + file)
    }
    return { event, groups, group, found: matches[0] }
  })
  const present = actions.every(a => a.found)
  if (!present && actions.some(a => a.found)) {
    throw new Error('Incomplete SessionStart/SubagentStart pair. Review ' + file)
  }
  const status = remove ? (present ? 'remove' : 'absent') : (present ? 'installed' : 'add')
  if (status === 'add') {
    data.hooks ??= {}
    for (const { event, groups, group } of actions) data.hooks[event] = [...groups, group]
  } else if (status === 'remove') {
    for (const { event, groups, found } of actions) {
      data.hooks[event] = groups.filter(g => g !== found)
      if (data.hooks[event].length === 0) delete data.hooks[event]
    }
    if (Object.keys(data.hooks).length === 0) delete data.hooks
  }
  const change = status === 'add' || status === 'remove'
  // Only use a verified private backup to recover formatting when its content
  // is the exact logical result of removing this hook. Keep later edits.
  const after = !change ? before : status === 'remove' && original &&
    isDeepStrictEqual(parse(file, original), data) ? original : Buffer.from(JSON.stringify(data, null, 2) + '\n')
  function apply() {
    const current = snapshot(file)
    if (isDeepStrictEqual(current, after)) return { changed: false, backup: null }
    if (!isDeepStrictEqual(current, before)) throw new Error('Settings changed. Plan again: ' + file)
    return write(file, before, after, backupDir)
  }
  return { file, profile, command, status, apply, before }
}
