import {
  lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { planAdapter } from './adapter.mjs';
import { agents, checkout, mapPath, mapText, overlaps, plainFile, registry, render, validId } from './projects.mjs';
import { name, version } from './identity.mjs';
import { fingerprint } from './records.mjs';
import { botStatus, planBot } from './bot.mjs';
import { validateMode } from './onboarding.mjs';

const source = dirname(fileURLToPath(import.meta.url));
const modules = ['adapter', 'cli', 'identity', 'install', 'projects', 'records', 'workflow',
  'coordinator', 'tasks', 'evaluate', 'delivery', 'bot', 'onboarding', 'wizard'].map(n => n + '.mjs');
const areas = ['areas', 'judgment', 'lessons', 'loops', 'inbox', 'evals'];
const stat = p => lstatSync(p, { throwIfNoEntry: false });
const mkdir = p => mkdirSync(p, { recursive: true, mode: 0o700 });
const create = (p, body) => writeFileSync(p, body, { flag: 'wx', mode: 0o600 });

export function paths(home) {
  return {
    brain: join(home, '.' + name),
    runtime: join(home, '.local', 'share', name, 'releases', version),
  };
}

function safeDirectory(dir) {
  for (let p = dir; p !== dirname(p); p = dirname(p)) {
    if (stat(p) && !stat(p).isDirectory()) throw Error('Path contains a symlink or non-directory: ' + p);
    if (stat(join(p, '.git'))) throw Error('Private state and installed code must stay outside Git repositories.');
  }
}

function validateRuntime(runtime) {
  if (!stat(runtime)) return;
  for (const file of modules) {
    const target = join(runtime, file);
    if (!plainFile(target) || !readFileSync(target).equals(readFileSync(join(source, file)))) {
      throw Error('Existing release differs from source. Nothing overwritten.');
    }
  }
}

function deploy(runtime) {
  validateRuntime(runtime);
  if (stat(runtime)) return;
  const temp = runtime + '.install-' + randomUUID();
  mkdir(temp);
  try {
    for (const file of modules) create(join(temp, file), readFileSync(join(source, file)));
    renameSync(temp, runtime);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function localExclusion(root, common, file, remove) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { env, encoding: 'utf8', stdio: 'pipe' });
  if (git('ls-files', '--', file)) throw Error('Refusing to write tracked local settings.');
  if (remove) return null;
  const exclude = join(common, 'info', 'exclude');
  const existing = plainFile(exclude) ? readFileSync(exclude, 'utf8') : '';
  const line = '/.claude/settings.local.json';
  const ignored = () => {
    try { git('check-ignore', '--no-index', '-q', '--', file); return true; }
    catch (error) { if (error.status === 1) return false; throw error; }
  };
  if (ignored()) return null;
  if (existing.split(/\r?\n/).includes(line)) throw Error('A conflicting ignore rule exposes local settings.');
  return { exclude, apply() {
    const info = dirname(exclude);
    if (!stat(info)) mkdirSync(info, { mode: 0o700 });
    if (!stat(info).isDirectory() || (plainFile(exclude) ? readFileSync(exclude, 'utf8') : '') !== existing) {
      throw Error('Local excludes changed. Plan again.');
    }
    writeFileSync(exclude, '\n' + line + '\n', { flag: 'a', mode: 0o600 });
    if (!ignored()) {
      if (readFileSync(exclude, 'utf8') === existing + '\n' + line + '\n') writeFileSync(exclude, existing);
      throw Error('A conflicting Git rule prevents ignoring local settings.');
    }
  } };
}

export function plan({ home, env, agent, project, id, remove = false, local = false, autoFacts,
  mode, botHome, inspectOnly = false }) {
  if (!agents.includes(agent)) throw Error('Choose exactly one agent: claude or codex.');
  if (!inspectOnly && !remove) validateMode({ mode, botHome });
  const { brain, runtime } = paths(home);
  const { root, common, identity } = checkout(project);
  if (overlaps(root, source)) throw Error('Select your project, outside the engine checkout.');
  const script = join(runtime, 'cli.mjs');
  const adapter = planAdapter({ agent, home, env, script, remove, localRoot: local ? root : undefined });
  const exclusion = local ? localExclusion(root, common, adapter.file, remove) : null;
  for (const dir of [brain, runtime, dirname(adapter.profile)]) {
    safeDirectory(dir);
    if (overlaps(root, dir) || overlaps(common, dir)) throw Error('Target overlaps the selected repository.');
  }
  if (overlaps(brain, source) || overlaps(brain, dirname(adapter.file)) || overlaps(runtime, dirname(adapter.file))) {
    throw Error('Engine, private brain and agent settings must be separate.');
  }
  if (stat(brain) && (!plainFile(join(brain, 'projects.json')) || (stat(brain).mode & 0o077))) {
    throw Error('Private directory is unrecognized or readable by others. Refusing to adopt it.');
  }
  if (!remove) validateRuntime(runtime);
  const db = registry(brain);
  const previous = JSON.stringify(db);
  if (db.profiles[agent] && db.profiles[agent] !== adapter.profile) {
    throw Error('A different profile is registered for this agent. Use the original profile.');
  }
  const match = db.projects.find(p => p.common === common);
  if (agent === 'claude' && db.projects.some(p => p.agents.includes(agent) && Boolean(p.localRoots?.length) !== local)) {
    throw Error('Profile hook mode differs. Use --local for local installations. Disconnect before switching modes.');
  }
  if (match && match.identity !== identity && !remove) {
    throw Error('A different Git repository now occupies this path. No private data was transferred.');
  }
  if (!id) id = match?.id;
  if (!validId(id)) throw Error('Use --id with a short lowercase name, digits or hyphens.');
  if ((match && match.id !== id) || db.projects.some(p => p.id === id && p.common !== common)) {
    throw Error('A name or checkout is already bound to a different project.');
  }
  if (remove && !match) throw Error('This checkout is not registered.');
  const entry = match ?? { id, common, identity, agents: [] };
  const previousLink = entry.onboarding?.[agent];
  const link = inspectOnly || remove ? null : planBot({
    mode, botHome, agent, id, local, home, brain, runtime, source, root, common, script,
    profile: adapter.profile, previous: previousLink,
  });
  const roots = entry.localRoots ?? [];
  if (local && remove && !roots.includes(root) && entry.agents.includes(agent)) throw Error('No local hook registered in this worktree.');
  if (local) entry.localRoots = remove ? roots.filter(p => p !== root) : [...new Set([...roots, root])];
  if (autoFacts !== undefined && !remove) entry.autoFacts = autoFacts;
  if (!match) db.projects.push(entry);
  if (remove && !(local && entry.localRoots.length)) entry.agents = entry.agents.filter(a => a !== agent);
  else if (!entry.agents.includes(agent)) entry.agents.push(agent);
  const detach = remove && !!previousLink && !entry.agents.includes(agent);
  if (detach) delete entry.onboarding[agent];
  if (link) (entry.onboarding ??= {})[agent] = link.record;
  const remains = db.projects.some(p => p.agents.includes(agent));
  const keep = !local && remove && remains;
  if (remove && !remains) delete db.profiles[agent];
  else db.profiles[agent] = adapter.profile;
  const file = mapPath(brain, id);
  let legacyBase;
  if (!remove) {
    for (const area of areas) safeDirectory(join(brain, area));
    if (!match && stat(file)) throw Error('A private map already exists at this name. Choose another id.');
    if (match) {
      const base = mapText(brain, id);
      if (!entry.base && !JSON.parse(previous).projects.find(p => p.id === id).agents.length) {
        legacyBase = base;
        entry.base = fingerprint(base);
      }
      if (!entry.base || fingerprint(base) !== entry.base) throw Error('Map changed or predates review. Review the map or disconnect the old release first.');
      render(id, base);
    }
  }
  const bot = link ? link.bot : botStatus(previousLink, brain, id, agent);
  const onboardingMode = link?.record.mode ?? previousLink?.mode ?? null;
  const summary = { version, agent, id, checkout: root, engine: runtime, privateMap: file,
    registry: join(brain, 'projects.json'),
    createDirectories: remove ? [] : [brain, ...areas.map(a => join(brain, a))].filter(dir => !stat(dir)),
    installModules: !remove && !stat(runtime) ? modules : [],
    map: match ? 'preserve' : 'create', settings: adapter.file, profile: adapter.profile,
    mode: local ? 'local' : 'user', exclude: exclusion?.exclude,
    onboardingMode, bot, coordinator: onboardingMode === 'new-bot' ? bot.directory : null,
    ...(remove && bot && { botAction: !detach ? 'shared' : bot.state === 'installed' ? 'remove-skill' : 'preserve' }),
    autoFacts: Boolean(entry.autoFacts), hook: keep ? 'shared' : adapter.status,
    autoFactSource: entry.autoFacts ? 'docs/tactpin-facts.md' : null,
    command: adapter.command, action: remove ? 'disconnect' : 'connect',
    notice: 'Maps can reach the agent provider and logs. Keep approvals enabled for consequential actions. No secrets or standing permissions.' };

  function apply(rule = '') {
    if (inspectOnly) throw Error('Diagnostics are read-only.');
    if (rule && (remove || match)) throw Error('Cannot overwrite a map during setup. Edit the private file instead.');
    if (rule && (/[\x00-\x1f\x7f]/.test(rule) || !rule.trim() || Buffer.byteLength(rule) > 500)) {
      throw Error('Use one nonempty line of at most 500 UTF-8 bytes.');
    }
    const initial = '# ' + id + '\n' + (rule ? '- ' + rule.trim() + '\n' : '');
    if (!match) {
      render(id, initial.trim());
      entry.base = fingerprint(initial.trim());
    }
    if (!remove) deploy(runtime);
    if (!stat(brain)) {
      mkdirSync(brain, { mode: 0o700 });
      create(join(brain, 'projects.json'), JSON.stringify({ version: 1, profiles: {}, projects: [] }) + '\n');
    }
    const lock = join(brain, '.setup-lock');
    mkdirSync(lock, { mode: 0o700 });
    const temp = join(lock, 'projects.json');
    let created = false, botFilesCreated = 0, committed = false;
    try {
      const current = checkout(root);
      if (JSON.stringify(registry(brain)) !== previous || current.common !== common || current.identity !== identity) {
        throw Error('Project registration changed. Plan again.');
      }
      if (!remove) {
        for (const area of areas) mkdir(join(brain, area));
        exclusion?.apply();
        botFilesCreated = link.apply();
        if (!match) { create(file, initial); created = true; }
      }
      const changed = JSON.stringify(db) !== previous;
      if (changed) create(temp, JSON.stringify(db, null, 2) + '\n');
      // Publish a new mapping last. A half-installed hook has no new data to deliver.
      const receipt = keep ? { changed: false, backup: null } : adapter.apply();
      if (changed) renameSync(temp, join(brain, 'projects.json'));
      committed = true;
      created = false;
      const botResult = detach ? botStatus(previousLink, brain, id, agent, true) : bot;
      return { ...summary, applied: true, registrationChanged: changed, settingsChanged: receipt.changed, backup: receipt.backup,
        bot: botResult, botFilesCreated,
        coordinatorFilesCreated: summary.onboardingMode === 'new-bot' ? botFilesCreated : 0 };
    } finally {
      if (!committed) link?.rollback();
      if (created) rmSync(file, { force: true });
      rmSync(lock, { recursive: true, force: true });
    }
  }
  function preview(rule) {
    if (rule && (remove || match)) throw Error('Existing maps require separate review. Omit --rule-stdin.');
    if (rule && (/[\x00-\x1f\x7f]/.test(rule) || !rule.trim() || Buffer.byteLength(rule) > 500)) {
      throw Error('Use one nonempty line of at most 500 UTF-8 bytes.');
    }
    if (rule) render(id, rule);
    return { ...summary, preference: rule.trim() || legacyBase || null, applied: false,
      confirm: fingerprint(summary, previous, identity, rule, legacyBase, adapter.before, link?.seal).slice(0, 24) };
  }
  return { summary, apply, preview };
}
