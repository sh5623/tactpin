import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readlinkSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { adapterCommand } from './adapter.mjs';
import { name, version } from './identity.mjs';

const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const absolute = x => typeof x === 'string' && isAbsolute(x) && resolve(x) === x && !/[\x00-\x1f\x7f]/.test(x);
const unsafe = 'Cannot safely inspect the hook configuration';
const collision = 'Another startup hook may deliver project context';
const disabled = 'Claude startup hooks are disabled';
const invalid = () => { throw Error(unsafe); };

// Inspect declarations only. Never evaluate a hook, matcher or plugin script.
function read(file, boundary) {
  const parents = [];
  for (let p = dirname(file); p !== dirname(p); p = dirname(p)) parents.push(p);
  for (const p of parents.reverse()) {
    if (process.platform === 'darwin' && (p === '/var' || p === '/tmp')) continue;
    const info = lstatSync(p, { throwIfNoEntry: false });
    if (!info) return null;
    if (!info.isDirectory() || (boundary && (p === boundary || p.startsWith(boundary + sep)) && !owned(info))) invalid();
  }
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (!info) return null;
  if ((boundary && !owned(info)) || !info.isFile() || info.nlink !== 1 || info.size > 2 * 1024 * 1024) invalid();
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const opened = fstatSync(fd);
    if (opened.dev !== info.dev || opened.ino !== info.ino) invalid();
    return new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(fd));
  } finally { closeSync(fd); }
}

function json(file, boundary) {
  const raw = read(file, boundary);
  if (raw === null) return null;
  const data = JSON.parse(raw);
  const keys = text => [...text.matchAll(/"(?:[^"\\]|\\.)*"\s*(:?)/g)].filter(m => m[1]).length;
  if (!object(data) || keys(raw) !== keys(JSON.stringify(data))) invalid();
  return data;
}

const provider = /(?:^|[^a-z0-9])(?:(?:work|second|project|team|agent|personal|session|code|claude|codex)[._-]?(?:brain|memory|context)|claude-mem|brain-map|context-injector)(?:$|[^a-z0-9])/i;
const injector = /additionalContext|(?:^|[^a-z0-9])(?:context|brain|memory)\.(?:[cm]?js|ts|py|sh|rb|ps1)\b|(?:inject|load|recall|deliver)[-_. ]?(?:context|preferences|memory|map)|(?:context|brain|memory)[-_. ]?(?:hook|inject|loader)|\bcontext\s+--hook\b/i;
const tactpin = /\/tactpin\/(?:releases|src)\/|\btactpin(?:\.mjs)?['"]?\s+hook\b/i;
const competing = text => provider.test(text) || injector.test(text) || /\bcli\.mjs['"]?\s+hook\s+--agent\b/i.test(text);
const knownPlugin = key => provider.test(key.split('@')[0]) || /^(?:tactpin|context|brain|memory)(?:@|$)/i.test(key);

function hasConflict(hooks, events, own, markStale) {
  if (!object(hooks)) invalid();
  // Keep checking after a conflict. A second command from an older Tactpin
  // release may still inject from a shared registry in manual mode.
  let conflict = false;
  for (const event of events) {
    if (!Object.hasOwn(hooks, event)) continue;
    const groups = hooks[event];
    if (!Array.isArray(groups)) invalid();
    let owned = false;
    for (const group of groups) {
      if (!object(group) || !Array.isArray(group.hooks)) invalid();
      for (const action of group.hooks) {
        if (!object(action)) invalid();
        if (action.type !== 'command' && !Object.hasOwn(action, 'command')) continue;
        if (typeof action.command !== 'string' || !action.command.trim()) invalid();
        if (action.command === own && action.type === 'command') {
          if (owned) conflict = true;
          owned = true;
        } else if (tactpin.test(action.command)) {
          markStale();
          conflict = true;
        } else if (competing(action.command)) conflict = true;
      }
    }
  }
  return conflict;
}

// A shared cache is an explicit choice. Only the single 'plugins' component
// may be an alias to a reviewed root. Resolve it before reading metadata so
// nested links cannot escape the cache, even via another profile's index row.
const owned = info => info.uid === process.getuid() && !(info.mode & 0o022);
function pluginStorage(base, roots) {
  const shared = roots.length > 0;
  for (const path of roots) {
    if (!absolute(path) || path === sep || realpathSync(path) !== path) invalid();
    const info = lstatSync(path);
    if (!info.isDirectory() || !owned(info)) invalid();
  }
  function alias(path) {
    if (!shared) return path;
    const info = lstatSync(path, { throwIfNoEntry: false });
    if (!info?.isSymbolicLink()) return path;
    const parent = dirname(path);
    if (info.uid !== process.getuid() || realpathSync(parent) !== parent || !owned(lstatSync(parent))) invalid();
    const destination = resolve(parent, readlinkSync(path));
    if (!roots.includes(destination) || realpathSync(path) !== destination) invalid();
    return destination;
  }
  const folder = alias(join(base, 'plugins'));
  const stores = [folder, ...roots];
  function location(dir) {
    if (!absolute(dir)) invalid();
    let store = stores.find(p => dir.startsWith(p + sep));
    if (!store && shared) {
      for (let p = dirname(dir); p !== dirname(p); p = dirname(p)) {
        if (basename(p) !== 'plugins') continue;
        const target = alias(p);
        if (target === p) continue;
        store = target;
        dir = join(store, dir.slice(p.length + 1));
        break;
      }
    }
    if (!store) invalid();
    return { dir, boundary: shared ? store : undefined };
  }
  return { folder, location, boundary: shared ? folder : undefined };
}

// The local marketplace ships a skill without a context hook. Check the
// installed manifest and conventional hook paths before allowing coexistence.
function onlySkill(base, agent, release, key, storage, active) {
  if (!release || key !== 'tactpin@tactpin-local') return false;
  const folder = join(storage?.folder ?? join(base, 'plugins'), 'cache', 'tactpin-local', 'tactpin', release);
  const boundary = storage?.boundary;
  const manifest = json(join(folder, '.' + agent + '-plugin', 'plugin.json'), boundary);
  if (!manifest || manifest.name !== 'tactpin' || manifest.version !== release ||
      Object.hasOwn(manifest, 'hooks') || read(join(folder, 'hooks','hooks.json'), boundary) !== null ||
      !read(join(folder,'skills','tactpin','SKILL.md'), boundary)) return false;
  if (agent === 'claude') {
    return Array.isArray(active) && active.length > 0 && active.every(row => storage.location(row.installPath).dir === folder);
  }
  return true;
}

function pluginConflict(base, active, root, scan, skillRelease, roots = []) {
  if (!active.length && !roots.length) return false;
  const storage = pluginStorage(base, roots);
  const index = json(join(storage.folder, 'installed_plugins.json'), storage.boundary);
  let conflict = active.some(key => knownPlugin(key) &&
    !onlySkill(base, 'claude', skillRelease, key, storage, index?.plugins?.[key]));
  if (!index) return conflict;
  if (!object(index.plugins)) invalid();
  const visited = new Set();
  for (const key of active) {
    if (!Object.hasOwn(index.plugins, key)) continue;
    const installations = index.plugins[key];
    for (const row of Array.isArray(installations) ? installations : [installations]) {
      if (!object(row)) invalid();
      if (row.projectPath && row.projectPath !== root) continue;
      const { dir, boundary } = storage.location(row.installPath);
      if (visited.has(dir)) continue;
      visited.add(dir);
      if (visited.size > 128) invalid();
      const manifest = json(join(dir, '.claude-plugin', 'plugin.json'), boundary);
      const custom = manifest?.hooks;
      const refs = custom === undefined ? [] : Array.isArray(custom) ? custom : [custom];
      if (refs.length > 32) invalid();
      for (const ref of new Set(['hooks/hooks.json', ...refs])) {
        let data = ref;
        if (typeof ref === 'string') {
          const file = resolve(dir, ref);
          if (!file.startsWith(dir + sep) || !file.endsWith('.json')) invalid();
          data = json(file, boundary);
          if (data === null && ref === 'hooks/hooks.json') continue;
        }
        if (!object(data)) invalid();
        if (scan(Object.hasOwn(data, 'hooks') ? data.hooks : data)) conflict = true;
      }
    }
  }
  return conflict;
}

// Best effort for inline Codex hook tables. Ordinary model and profile
// settings, comments, and commands attached to other events are unrelated.
function inlineConflict(file, markStale, skillRelease) {
  const text = read(file);
  if (!text) return false;
  let table = '', start = false, conflict = false;
  for (const line of text.split(/\r?\n/)) {
    const content = line.trimStart();
    if (content.startsWith('#')) continue;
    const header = /^\[{1,2}\s*([a-z0-9_."@'-]+)\s*\]{1,2}/i.exec(content);
    if (header) {
      table = header[1].replace(/["']/g, '');
      start = /(?:^|\.)hooks\.SessionStart\b/i.test(table);
    }
    if (table.startsWith('plugins.') && knownPlugin(table.slice(8)) && /^enabled\s*=\s*true\b/.test(content) &&
        !onlySkill(dirname(file), 'codex', skillRelease, table.slice(8))) conflict = true;
    if (/^(?:hooks\.)?SessionStart\s*=/i.test(content) && (!table || table === 'hooks')) start = true;
    if (start || /^hooks\s*=.*SessionStart/i.test(content)) {
      if (tactpin.test(content)) { markStale(); conflict = true; }
      else if (competing(content)) conflict = true;
    }
  }
  return conflict;
}

export function inspectRouting({
  home, root, profile, agent, script, local = false, callerProfile, skillRelease, pluginRoots = [], cwd = root,
}) {
  const conflicts = [];
  let staleTactpin = false;
  const markStale = () => { staleTactpin = true; };
  function check(source, inspect) {
    try {
      if (inspect()) conflicts.push({ source, reason: collision });
    } catch { conflicts.push({ source, reason: unsafe }); }
  }
  check('profile selection', () => {
    if (![home, root, profile, cwd].every(absolute) || !['claude', 'codex'].includes(agent)) invalid();
    if (cwd !== root && !cwd.startsWith(root + sep)) invalid();
    const scopes = [root];
    for (let p = cwd; p !== root; p = dirname(p)) scopes.splice(1, 0, p);
    if (!Array.isArray(pluginRoots) || pluginRoots.length > 16 || (agent !== 'claude' && pluginRoots.length)) invalid();
    script ??= join(home, '.local', 'share', name, 'releases', version, 'cli.mjs');
    if (!absolute(script) || (agent === 'codex' && local)) invalid();
    const base = dirname(profile);
    const events = agent === 'claude' ? ['SessionStart', 'SubagentStart'] : ['SessionStart'];
    const scan = (hooks, own) => hasConflict(hooks, events, own, markStale);
    const command = adapterCommand({ agent, script, home, profile, local });
    let hooksDisabled = false;
    function config(label, path, own = false) {
      let enabled = {};
      check(label, () => {
        const data = json(path);
        if (!data) return false;
        if (agent === 'claude' && label !== 'caller hooks' && Object.hasOwn(data, 'disableAllHooks')) {
          if (typeof data.disableAllHooks !== 'boolean') invalid();
          hooksDisabled = data.disableAllHooks;
        }
        if (agent === 'claude' && Object.hasOwn(data, 'enabledPlugins')) {
          if (!object(data.enabledPlugins)) invalid();
          enabled = data.enabledPlugins;
        }
        return Object.hasOwn(data, 'hooks') && scan(data.hooks, own ? command : undefined);
      });
      return enabled;
    }
    const user = config('profile hooks', profile, !local);
    if (agent === 'claude') {
      let caller;
      if (local && callerProfile !== undefined && callerProfile !== profile) {
        if (!absolute(callerProfile) || basename(callerProfile) !== 'settings.json') invalid();
        caller = config('caller hooks', callerProfile);
      }
      // Keep checkout overrides effective in subdirectories. A provider
      // disabled for one project can remain active elsewhere in this profile.
      let overrides = {};
      for (const dir of scopes) {
        const project = config('project settings', join(dir, '.claude', 'settings.json'));
        const checkout = config('local settings', join(dir, '.claude', 'settings.local.json'), local && dir === root);
        overrides = { ...overrides, ...project, ...checkout };
        const active = flags => Object.entries({ ...flags, ...overrides })
          .filter(([, on]) => on !== false).map(([key]) => key);
        check('enabled plugins', () => pluginConflict(base, active(user), dir, scan, skillRelease, pluginRoots));
        if (caller) check('caller plugins', () => pluginConflict(dirname(callerProfile), active(caller), dir, scan));
      }
      if (hooksDisabled) conflicts.push({ source: 'disableAllHooks', reason: disabled });
    } else {
      check('profile config.toml', () => inlineConflict(join(base, 'config.toml'), markStale, skillRelease));
      for (const dir of scopes) {
        const project = join(dir, '.codex');
        config('project hooks', join(project, 'hooks.json'));
        check('project config.toml', () => inlineConflict(join(project, 'config.toml'), markStale));
      }
    }
  });
  const message = conflicts.length
    ? conflicts.map(c => c.reason + ' (' + c.source + ').').join(' ') +
      (staleTactpin ? ' Disconnect the other Tactpin command with its original CLI and profile before reconnecting.'
        : ' Review existing hooks or use --delivery manual to keep the current injector.')
    : '';
  return { safe: !conflicts.length, staleTactpin, conflicts, message };
}

// Stable diagnostics for the per-project probe. Never propagate raw parser
// exceptions, private paths, or the command strings that triggered a conflict.
export function routingIssue(result) {
  if (result.safe) return null;
  if (result.conflicts.some(c => c.reason === unsafe)) return 'settings-unreadable';
  if (result.conflicts.some(c => c.reason === disabled)) return 'hooks-disabled';
  return result.staleTactpin ? 'other-tactpin-hook' : 'hook-conflict';
}

export function assertRouting(options) {
  const result = inspectRouting(options);
  if (!result.safe) throw Error(result.message);
  return result;
}
