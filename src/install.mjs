import {
  lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { planAdapter, profilePath } from './adapter.mjs';
import { agents, checkout, mapPath, mapText, overlaps, plainFile, registry, render, validId } from './projects.mjs';
import { name, version } from './identity.mjs';
import { compose, fingerprint, loadState } from './records.mjs';
import { initialMap, library, planNotes } from './workspace.mjs';
import { assertRouting, inspectRouting } from './routing.mjs';
import { botStatus, planBot } from './bot.mjs';
import { validateMode } from './onboarding.mjs';

const source = dirname(fileURLToPath(import.meta.url));
const modules = ['adapter', 'cli', 'identity', 'install', 'projects', 'records', 'workflow',
  'coordinator', 'tasks', 'evaluate', 'delivery', 'bot', 'onboarding', 'wizard',
  'notes', 'workspace', 'routing', 'interviews', 'trial', 'schedule'].map(n => n + '.mjs');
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

function validatePrivate(brain) {
  safeDirectory(brain);
  if (stat(brain) && (!plainFile(join(brain, 'projects.json')) || (stat(brain).mode & 0o077) ||
      stat(brain).uid !== process.getuid())) {
    throw Error('Private directory is unrecognized or readable by others. Refusing to adopt it.');
  }
}

function checkUpgrade(db) {
  if (db.projects.some(entry => entry.agents.length && !entry.noteHash)) {
    throw Error('Disconnect older Tactpin registrations using the original CLI before upgrading.');
  }
}

export function plan({ home, env, agent, project, id, remove = false, local = false, autoFacts,
  mode, botHome, inspectOnly = false, folder, lang, delivery }) {
  if (!agents.includes(agent)) throw Error('Choose exactly one agent: claude or codex.');
  if (!inspectOnly && !remove) validateMode({ mode, botHome });
  const { brain, runtime } = paths(home);
  const { root, common, identity } = checkout(project);
  if (overlaps(root, source)) throw Error('Select your project, outside the engine checkout.');
  const script = join(runtime, 'cli.mjs');
  validatePrivate(brain);
  const db = registry(brain);
  if (!remove && !inspectOnly) checkUpgrade(db);
  const previous = JSON.stringify(db);
  const match = db.projects.find(p => p.common === common);
  const registered = match?.agents.includes(agent);
  if (delivery !== undefined && !['auto', 'manual'].includes(delivery)) throw Error('Choose --delivery auto or manual.');
  const wasManual = !!match?.manual?.includes(agent);
  const manual = delivery ? delivery === 'manual' : wasManual;
  if (registered && wasManual !== manual) throw Error('Disconnect before switching delivery modes.');
  if (manual && local) throw Error('Manual delivery has no hook. Omit --local.');
  const profile = profilePath(agent, home, env);
  const route = { home, profile, root, agent, script, local };
  const routing = remove ? null : manual || inspectOnly ? inspectRouting(route) : assertRouting(route);
  if (manual && !inspectOnly && routing?.staleTactpin) throw Error('Disconnect previous Tactpin hooks before using manual delivery.');
  const adapter = manual ? { profile, file: null, command: null, status: 'manual', apply: () => ({ changed: false, backup: null }) }
    : planAdapter({ agent, home, env, script, remove, localRoot: local ? root : undefined });
  const exclusion = local ? localExclusion(root, common, adapter.file, remove) : null;
  for (const dir of [brain, runtime, dirname(adapter.profile)]) {
    safeDirectory(dir);
    if (overlaps(root, dir) || overlaps(common, dir)) throw Error('Target overlaps the selected repository.');
  }
  if (overlaps(brain, source) || overlaps(brain, dirname(profile)) || overlaps(runtime, dirname(profile))) {
    throw Error('Engine, private brain and agent settings must be separate.');
  }
  if (!remove) validateRuntime(runtime);
  if (db.profiles[agent] && db.profiles[agent] !== adapter.profile) {
    throw Error('A different profile is registered for this agent. Use the original profile.');
  }
  if (!manual && agent === 'claude' && db.projects.some(p => p.agents.includes(agent) &&
      !p.manual?.includes(agent) && Boolean(p.localRoots?.length) !== local)) {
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
  const space = db.spaces?.find(s => s.id === id);
  const preserve = !!(match || space);
  if (space) db.spaces = db.spaces.filter(s => s !== space);
  const entry = match ?? { ...space, id, common, identity, agents: [] };
  if (!inspectOnly && !remove) db.notes = library(db, { home, folder, lang });
  const previousLink = entry.onboarding?.[agent];
  const link = inspectOnly || remove ? null : planBot({
    mode, botHome, agent, id, local, home, brain, runtime, source, root, common, script,
    profile: adapter.profile, previous: previousLink, manual, directory: db.notes.directory,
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
  if (detach && entry.interview?.agent === agent) delete entry.interview;
  if (manual && !remove && !entry.manual?.includes(agent)) (entry.manual ??= []).push(agent);
  if (remove && entry.manual) entry.manual = entry.manual.filter(a => a !== agent);
  if (link) (entry.onboarding ??= {})[agent] = link.record;
  const remains = db.projects.some(p => p.agents.includes(agent));
  const keep = !manual && !local && remove && db.projects.some(p => p.agents.includes(agent) && !p.manual?.includes(agent));
  if (remove && !remains) delete db.profiles[agent];
  else db.profiles[agent] = adapter.profile;
  const file = mapPath(brain, id);
  let legacyBase;
  if (!remove) {
    for (const area of areas) safeDirectory(join(brain, area));
    if (!preserve && stat(file)) throw Error('A private map already exists at this name. Choose another id.');
    if (preserve) {
      const base = mapText(brain, id);
      if (match && !entry.base && !JSON.parse(previous).projects.find(p => p.id === id).agents.length) {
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
    map: preserve ? 'preserve' : 'create', attachingSpace: !!space, delivery: manual ? 'manual' : 'auto',
    routing, settings: adapter.file, profile: adapter.profile,
    mode: manual ? 'manual' : local ? 'local' : 'user', exclude: exclusion?.exclude,
    onboardingMode, bot, coordinator: onboardingMode === 'new-bot' ? bot.directory : null,
    ...(remove && bot && { botAction: !detach ? 'shared' : bot.state === 'installed' ? 'remove-skill' : 'preserve' }),
    autoFacts: Boolean(entry.autoFacts), hook: keep ? 'shared' : adapter.status,
    autoFactSource: entry.autoFacts ? 'docs/tactpin-facts.md' : null,
    command: adapter.command, action: remove ? 'disconnect' : 'connect',
    notice: 'Maps can reach the agent provider and logs. Keep approvals enabled for consequential actions. No secrets or standing permissions.' };

  function prepare(rule) {
    if (rule && (remove || preserve)) throw Error('Existing maps require separate review. Omit --rule-stdin.');
    if (remove) return {};
    const initial = preserve ? mapText(brain, id) + '\n' : initialMap(id, rule);
    const state = preserve ? loadState(brain, id) : { items: [], tasks: [] };
    const notes = planNotes(db, entry, home, initial, state,
      [root, common, source, dirname(profile), botHome].filter(Boolean), JSON.parse(previous));
    return { initial, notes, state, approvedText: compose(initial.trim(), state) };
  }
  let reviewed;
  function apply(rule = '') {
    if (inspectOnly) throw Error('Diagnostics are read-only.');
    const { initial, notes, state } = prepare(rule);
    if (reviewed && (reviewed.seal !== notes?.seal || rule !== reviewed.rule ||
        reviewed.ledger !== fingerprint(state))) throw Error('Notes changed. Preview again.');
    if (!preserve) entry.base = fingerprint(initial.trim());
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
        if (preserve && (fingerprint(loadState(brain, id)) !== fingerprint(state) ||
            mapText(brain, id) !== initial.trim())) throw Error('Approved content changed. Preview again.');
        if (!manual) assertRouting(route);
        else if (inspectRouting(route).staleTactpin) throw Error('An older Tactpin hook appeared. Disconnect it before manual setup.');
        notes.apply();
        exclusion?.apply();
        botFilesCreated = link.apply();
        if (!preserve) { create(file, initial); created = true; }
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
        bot: botResult, botFilesCreated, notes: notes?.summary,
        coordinatorFilesCreated: summary.onboardingMode === 'new-bot' ? botFilesCreated : 0 };
    } finally {
      if (!committed) { link?.rollback(); notes?.rollback(); }
      if (created) rmSync(file, { force: true });
      rmSync(lock, { recursive: true, force: true });
    }
  }
  function preview(rule = '') {
    const { notes, approvedText, state } = prepare(rule);
    reviewed = { seal: notes?.seal, rule, ledger: fingerprint(state) };
    const transfer = preserve && notes?.summary.create.includes(notes.summary.area);
    return { ...summary, notes: notes?.summary, preference: rule.trim() || legacyBase || null, applied: false,
      ...(preserve && !remove && { approvedText }),
      ...(transfer && { copyToNotes: mapText(brain, id) }),
      confirm: fingerprint(summary, previous, identity, rule, legacyBase, adapter.before, link?.seal, notes?.seal, state).slice(0, 24) };
  }
  return { summary, apply, preview };
}

export function planSpace({ home, id = 'desk', folder, lang, env = {} }, rule = '') {
  if (!validId(id)) throw Error('Choose a lowercase space ID with letters, digits or hyphens.');
  const { brain, runtime } = paths(home);
  validatePrivate(brain);
  safeDirectory(runtime);
  validateRuntime(runtime);
  const db = registry(brain);
  checkUpgrade(db);
  const previous = JSON.stringify(db);
  if (db.projects.some(p => p.id === id)) throw Error('Already associated with a Git project. Use --project.');
  db.notes = library(db, { home, folder, lang });
  const file = mapPath(brain, id);
  const space = db.spaces?.find(s => s.id === id);
  if (space && rule) throw Error('Edit your existing note and use review-map.');
  if (!space && stat(file)) throw Error('Existing private file. Choose a different ID.');
  const initial = space ? mapText(brain, id) + '\n' : initialMap(id, rule);
  if (space && space.base !== fingerprint(initial.trim())) throw Error('Changed private snapshot. Review it first.');
  const entry = space ?? { id, agents: [], base: fingerprint(initial.trim()) };
  if (!space) (db.spaces ??= []).push(entry);
  const state = space ? loadState(brain, id) : { items: [], tasks: [] };
  const notes = planNotes(db, entry, home, initial, state,
    [source, ...agents.map(a => dirname(profilePath(a, home, env)))], JSON.parse(previous));
  const dirs = areas.map(a => join(brain, a));
  dirs.forEach(safeDirectory);
  const summary = { id, version, action: 'init', engine: runtime,
    notes: notes.summary, registry: join(brain, 'projects.json'), privateMap: file,
    createDirectories: [brain, ...dirs].filter(p => !stat(p)),
    installModules: stat(runtime) ? [] : modules, map: space ? 'preserve' : 'create',
    settings: null, hook: null, bot: null, mode: 'manual', delivery: 'manual' };
  const confirm = fingerprint(summary, previous, notes.seal, rule, state).slice(0, 24);
  function apply(token) {
    if (token !== confirm) throw Error('Show the exact folder preview and pass --apply --confirm TOKEN.');
    deploy(runtime);
    if (!stat(brain)) {
      mkdirSync(brain, { mode: 0o700 });
      create(summary.registry, JSON.stringify({ version: 1, profiles: {}, projects: [] }) + '\n');
    }
    const lock = join(brain, '.setup-lock');
    mkdirSync(lock, { mode: 0o700 });
    let created = false;
    try {
      if (JSON.stringify(registry(brain)) !== previous ||
          (space && fingerprint(loadState(brain, id)) !== fingerprint(state))) {
        throw Error('Workspace changed. Preview again.');
      }
      for (const dir of dirs) mkdir(dir);
      notes.apply();
      if (!space) { create(file, initial); created = true; }
      if (previous !== JSON.stringify(db)) {
        const temp = join(lock, 'projects.json');
        create(temp, JSON.stringify(db, null, 2) + '\n');
        renameSync(temp, summary.registry);
      }
      return { ...summary, applied: true, next: 'Open Start.md or use context --space ' + id };
    } catch (error) {
      notes.rollback();
      if (created) rmSync(file, { force: true });
      throw error;
    } finally { rmSync(lock, { force: true, recursive: true }); }
  }
  return { preview: { ...summary, applied: false, preference: rule.trim() || null, confirm }, apply };
}
