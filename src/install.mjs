import {
  lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { planAdapter, profilePath } from './adapter.mjs';
import { agents, binding, checkout, enrollment, mapPath, mapText, overlaps, plainFile, registry, render, validId } from './projects.mjs';
import { name, version } from './identity.mjs';
import { compose, fingerprint, loadState } from './records.mjs';
import { initialMap, library, planNotes } from './workspace.mjs';
import { assertRouting, inspectRouting } from './routing.mjs';
import { anchorReady, botStatus, planBot } from './bot.mjs';
import { validateMode, validTitle } from './onboarding.mjs';

const source = dirname(fileURLToPath(import.meta.url));
const modules = ['adapter', 'cli', 'identity', 'install', 'projects', 'records', 'workflow',
  'coordinator', 'tasks', 'evaluate', 'delivery', 'bot', 'onboarding', 'wizard',
  'notes', 'workspace', 'routing', 'interviews', 'trial', 'schedule', 'migration', 'transition'].map(n => n + '.mjs');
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
  if (db.projects.some(entry => entry.agents.some(agent => !entry.noteHash || !entry.epochs?.[agent]))) {
    throw Error('Disconnect older Tactpin registrations using the original CLI before upgrading.');
  }
}

// The ID, approved map and ledger survive. Do not carry permissions, profiles,
// local roots, trusted fact sources or bot approval into the standalone space.
function releaseSpace(db, entry) {
  const { id, title, base, noteHash, lines, common, identity, knowledge, knowledgeApproval } = entry;
  const space = { id, title, base, noteHash, lines, knowledge, knowledgeApproval,
    agents: [], detachedFrom: { common, identity } };
  db.projects = db.projects.filter(p => p !== entry);
  (db.spaces ??= []).push(space);
  for (const agent of agents) {
    if (!db.projects.some(p => p.agents.includes(agent))) delete db.profiles[agent];
  }
  return space;
}

function nameEntry(entry, title) {
  if (title === undefined) return;
  if (!validTitle(title)) throw Error('Use a short work title with letters, numbers, spaces or ._-');
  if (entry.noteHash && entry.title !== title) throw Error('Keep the existing work title when reconnecting.');
  entry.title = title;
}

function sameRepo(root, entry) {
  try {
    const actual = checkout(root);
    return actual.root === root && actual.common === entry.common && actual.identity === entry.identity &&
      (!entry.localKeys?.[root] || actual.rootKey === entry.localKeys[root]);
  } catch { return false; }
}

function disconnected(id, root, agent) {
  const summary = { version, id, agent, checkout: root, action: 'disconnect', hook: 'absent', returnedToSpace: true };
  return { summary, preview: () => ({ ...summary, applied: false }),
    apply: () => ({ ...summary, applied: true, settingsChanged: false, registrationChanged: false }) };
}

export function plan({ home, env, agent, project, id, remove = false, local = false, autoFacts,
  mode, botHome, inspectOnly = false, folder, lang, delivery, binding: expected, title }) {
  if (!agents.includes(agent)) throw Error('Choose exactly one agent: claude or codex.');
  if (!inspectOnly && !remove) validateMode({ mode, botHome });
  const { brain, runtime } = paths(home);
  const { root, common, identity, rootKey } = checkout(project);
  if (overlaps(root, source)) throw Error('Select your project, outside the engine checkout.');
  const script = join(runtime, 'cli.mjs');
  validatePrivate(brain);
  const db = registry(brain);
  if (!remove && !inspectOnly) checkUpgrade(db);
  const previous = JSON.stringify(db);
  // Earlier runtimes do not understand enrollment guards. Once upgraded
  // they must reject the registry rather than follow a stale bot command.
  if (!remove && !inspectOnly) db.version = 2;
  const match = db.projects.find(p => p.common === common);
  const registered = match?.agents.includes(agent);
  const replacedCheckout = !!(local && match?.localKeys?.[root] && match.localKeys[root] !== rootKey);
  if (remove && replacedCheckout) throw Error('A different worktree occupies this path. Review recovery first.');
  const profile = profilePath(agent, home, env);
  if (expected !== undefined) binding(brain, agent, root, profile, expected);
  if (match && match.identity !== identity) {
    throw Error('A different Git repository now occupies this path. Use init --recover with the old ID to review detachment.');
  }
  const restored = db.spaces?.find(s => s.detachedFrom?.common === common && s.detachedFrom.identity === identity);
  if (!id) id = match?.id ?? restored?.id;
  if (!validId(id)) throw Error('Use --id with a short lowercase name, digits or hyphens.');
  if ((match && match.id !== id) || db.projects.some(p => p.id === id && p.common !== common)) {
    throw Error('A name or checkout is already bound. For a missing checkout use init --recover with its ID.');
  }
  if (remove && !registered) {
    if (!match && restored?.id === id) return disconnected(id, root, agent);
    throw Error('This checkout is not registered for that agent.');
  }
  if (delivery !== undefined && !['auto', 'manual'].includes(delivery)) throw Error('Choose --delivery auto or manual.');
  const wasManual = !!match?.manual?.includes(agent);
  const manual = delivery ? delivery === 'manual' : wasManual;
  if (registered && wasManual !== manual) throw Error('Disconnect before switching delivery modes.');
  if (manual && local) throw Error('Manual delivery has no hook. Omit --local.');
  const route = { home, profile, root, agent, script, local };
  const routing = remove ? null : manual || inspectOnly ? inspectRouting(route) : assertRouting(route);
  if (manual && !inspectOnly && routing?.staleTactpin) throw Error('Disconnect previous Tactpin hooks before using manual delivery.');
  const adapter = manual ? { profile, file: null, command: null, status: 'manual', apply: () => ({ changed: false, backup: null }) }
    : planAdapter({ agent, home, env, script, remove, localRoot: local ? root : undefined,
      allowLegacy: remove && registered && !match.epochs?.[agent] });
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
  const space = db.spaces?.find(s => s.id === id);
  if (space && db.transitions?.some(t => t.id === id && t.binding)) {
    throw Error('Restore the standalone bot link with transition --restore before attaching this work to Git.');
  }
  const preserve = !!(match || space);
  if (space) db.spaces = db.spaces.filter(s => s !== space);
  const entry = match ?? { ...space, id, common, identity, agents: [] };
  delete entry.detachedFrom;
  delete entry.spaceEpoch;
  nameEntry(entry, title);
  if (!inspectOnly && !remove) db.notes = library(db, { home, folder, lang });
  const previousLink = entry.onboarding?.[agent];
  const botLink = previousLink && previousLink.mode !== 'agent-only';
  const rebind = !!(botLink && !remove && !inspectOnly && !anchorReady(previousLink, brain, id, agent));
  const link = inspectOnly || remove ? null : planBot({
    mode, botHome, agent, id, local, home, brain, runtime, source, root, common, script,
    profile, previous: previousLink, manual, rebind, token: !rebind && previousLink?.binding || 'pending',
    directory: db.notes.directory,
  });
  const roots = (entry.localRoots ?? []).filter(p => !rebind || p !== previousLink.project || sameRepo(p, entry));
  if (local && remove && !roots.includes(root) && entry.agents.includes(agent)) throw Error('No local hook registered in this worktree.');
  if (local) entry.localRoots = remove ? roots.filter(p => p !== root) : [...new Set([...roots, root])];
  if (local && entry.localEpochs) {
    for (const p of Object.keys(entry.localEpochs)) if (!entry.localRoots.includes(p)) delete entry.localEpochs[p];
  }
  if (local && entry.localKeys) {
    for (const p of Object.keys(entry.localKeys)) if (!entry.localRoots.includes(p)) delete entry.localKeys[p];
  }
  if (autoFacts !== undefined && !remove) entry.autoFacts = autoFacts;
  if (!match) db.projects.push(entry);
  if (remove && !(local && entry.localRoots.length)) entry.agents = entry.agents.filter(a => a !== agent);
  else if (!entry.agents.includes(agent)) entry.agents.push(agent);
  const leaving = remove && !entry.agents.includes(agent);
  const anchorRemoved = !!(remove && local && botLink && previousLink.project === root);
  const detach = (leaving || anchorRemoved) && !!previousLink;
  if (leaving) {
    if (entry.epochs) delete entry.epochs[agent];
    if (entry.onboarding) delete entry.onboarding[agent];
  } else if (anchorRemoved) entry.onboarding[agent] = { ...previousLink, detached: true };
  const revokeInterview = !!(entry.interview?.agent === agent &&
    (detach || rebind || (remove && entry.interview.root === root)));
  if (revokeInterview) delete entry.interview;
  if (manual && !remove && !entry.manual?.includes(agent)) (entry.manual ??= []).push(agent);
  if (remove && entry.manual) entry.manual = entry.manual.filter(a => a !== agent);
  if (link) (entry.onboarding ??= {})[agent] = link.record;
  const remains = db.projects.some(p => p.agents.includes(agent));
  const keep = !manual && !local && remove && db.projects.some(p => p.agents.includes(agent) && !p.manual?.includes(agent));
  if (remove && !remains) delete db.profiles[agent];
  else db.profiles[agent] = adapter.profile;
  const returned = remove && !entry.agents.length && entry.base && entry.noteHash && db.notes
    ? releaseSpace(db, entry) : null;
  if (remove && !db.projects.some(p => p.agents.length)) db.version = 2;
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
  const bot = link ? link.bot : botStatus(previousLink, brain, id, agent, false, !remove);
  const onboardingMode = link?.record.mode ?? previousLink?.mode ?? null;
  const ko = db.notes?.lang === 'ko';
  const summary = { version, agent, id, title: entry.title, checkout: root, engine: runtime, privateMap: file,
    scope: ko ? 'Git 프로젝트 · ' + agent : 'Git project · ' + agent,
    returnedToSpace: !!returned, revokeInterview, reconnectBot: !!(anchorRemoved && !leaving),
    rebindBot: rebind, replacedCheckout,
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
    const initial = preserve ? mapText(brain, id) + '\n' : initialMap(id, rule, entry.title);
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
      create(join(brain, 'projects.json'), JSON.stringify({ version: 2, profiles: {}, projects: [] }) + '\n');
    }
    const lock = join(brain, '.setup-lock');
    mkdirSync(lock, { mode: 0o700 });
    const temp = join(lock, 'projects.json');
    let created = false, botFilesCreated = 0, committed = false;
    try {
      const current = checkout(root);
      if (JSON.stringify(registry(brain)) !== previous || current.common !== common || current.identity !== identity ||
          current.rootKey !== rootKey) {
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
        // A new nonce is minted only on apply. Repeated setup on an unchanged
        // registration retains the bot command and the current receipt epoch.
        if (!registered) (entry.epochs ??= {})[agent] = randomUUID();
        if (local) {
          if (!entry.localEpochs?.[root] || rebind || replacedCheckout) (entry.localEpochs ??= {})[root] = randomUUID();
          (entry.localKeys ??= {})[root] = rootKey;
        }
        if (rebind && !local) entry.epochs[agent] = randomUUID();
        const token = link.bot && enrollment(entry, agent, link.record.project, profile).binding;
        botFilesCreated = link.apply(token);
        if (!preserve) { create(file, initial); created = true; }
      }
      if (returned) returned.spaceEpoch = randomUUID();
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
        next: returned ? (ko ? '독립 업무 조회 · ' : 'Use your standalone space with ') + 'context --space ' + id :
          summary.reconnectBot ? (ko ? '남은 폴더에서 봇을 다시 연결하고 질문함을 재승인하세요.' :
            'Reconnect the bot from a remaining checkout and approve interview sync again.') :
          remove ? (ko ? '연결을 해제했습니다.' : 'Connection removed.') :
          manual ? (ko ? 'context로 직접 확인하세요.' : 'Read context explicitly.') :
          (ko ? '새 세션에서 실제 전달 여부를 확인하세요.' : 'Check delivery in a fresh session.'),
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
      confirm: fingerprint(summary, previous, identity, rootKey, rule, legacyBase, adapter.before, link?.seal, notes?.seal, state).slice(0, 24) };
  }
  return { summary, apply, preview };
}

// Recovery only changes the private registry and exact, unchanged bot skills.
// Never follow an old path into a replacement checkout or edit its settings.
function recoveryPlan(db, entry, brain) {
  const common = lstatSync(entry.common, { throwIfNoEntry: false, bigint: true });
  const same = common?.isDirectory() && [common.dev, common.ino, common.birthtimeNs].join('/') === entry.identity;
  if (same && entry.agents.length &&
      (!entry.localRoots?.length || entry.localRoots.some(root => sameRepo(root, entry)) ||
        entry.agents.some(agent => agent !== 'claude'))) {
    throw Error('This registration is still reachable. Disconnect each enrolled profile and checkout first.');
  }
  const links = Object.entries(entry.onboarding ?? {}).filter(([, link]) => link.mode !== 'agent-only');
  const settings = entry.agents.flatMap(agent => entry.manual?.includes(agent) ? [] :
    agent === 'claude' && entry.localRoots?.length
      ? entry.localRoots.map(p => join(p, '.claude', 'settings.local.json')) : [db.profiles[agent]]);
  const summary = { previousCommon: entry.common, previousAgents: entry.agents, revokeInterview: !!entry.interview,
    skills: links.map(([agent, link]) => botStatus(link, brain, entry.id, agent, false, false)),
    reviewOldSettings: settings,
    notice: 'Stop scheduled sync first. Old settings are left alone. Review any remaining hooks and altered skills manually.' };
  return { summary, removeLinks: () => links.map(([agent, link]) => botStatus(link, brain, entry.id, agent, true)) };
}

export function planSpace({ home, id, folder, lang, env = {}, title, recover = false }, rule = '') {
  if (recover && (!id || rule || title !== undefined)) throw Error('Use init --recover --id ID without a new rule or title.');
  if (id === undefined) id = 'desk';
  if (!validId(id)) throw Error('Choose a lowercase space ID with letters, digits or hyphens.');
  const { brain, runtime } = paths(home);
  validatePrivate(brain);
  safeDirectory(runtime);
  validateRuntime(runtime);
  const db = registry(brain);
  const previous = JSON.stringify(db);
  const project = db.projects.find(p => p.id === id);
  if (project && !recover) throw Error('Already associated with a Git project. Use --project or recover the missing registration.');
  if (recover && (!project || !project.base)) throw Error('No recoverable project with this ID.');
  const recovery = recover && recoveryPlan(db, project, brain);
  if (recover) releaseSpace(db, project);
  checkUpgrade(db);
  db.version = 2;
  db.notes = library(db, { home, folder, lang });
  const file = mapPath(brain, id);
  const space = db.spaces?.find(s => s.id === id);
  if (space && rule) throw Error('Edit your existing note and use review-map.');
  if (!space && stat(file)) throw Error('Existing private file. Choose a different ID.');
  const initial = space ? mapText(brain, id) + '\n' : initialMap(id, rule, title);
  if (space && space.base !== fingerprint(initial.trim())) throw Error('Changed private snapshot. Review it first.');
  const entry = space ?? { id, agents: [], base: fingerprint(initial.trim()) };
  nameEntry(entry, title);
  if (!space) (db.spaces ??= []).push(entry);
  const state = space ? loadState(brain, id) : { items: [], tasks: [] };
  const notes = planNotes(db, entry, home, initial, state,
    [source, ...agents.map(a => dirname(profilePath(a, home, env)))], JSON.parse(previous));
  const dirs = areas.map(a => join(brain, a));
  dirs.forEach(safeDirectory);
  const ko = db.notes.lang === 'ko';
  const summary = { id, title: entry.title, version, action: recover ? 'recover' : 'init', engine: runtime,
    scope: ko ? '독립 업무 · 자동 전달 없음' : 'Standalone space · manual delivery',
    next: (ko ? 'Start.md를 열거나 승인한 기준을 확인하세요 · ' : 'Open Start.md or use ') + 'context --space ' + id,
    ...(recovery && { recovery: recovery.summary }),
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
      create(summary.registry, JSON.stringify({ version: 2, profiles: {}, projects: [] }) + '\n');
    }
    const lock = join(brain, '.setup-lock');
    mkdirSync(lock, { mode: 0o700 });
    let created = false;
    try {
      const live = registry(brain);
      if (JSON.stringify(live) !== previous ||
          (space && (fingerprint(loadState(brain, id)) !== fingerprint(state) || mapText(brain, id) !== initial.trim())) ||
          (recover && fingerprint(recoveryPlan(live, project, brain).summary) !== fingerprint(recovery.summary))) {
        throw Error('Workspace changed. Preview again.');
      }
      for (const dir of dirs) mkdir(dir);
      notes.apply();
      if (!space) { create(file, initial); created = true; }
      if (!entry.spaceEpoch || recover) entry.spaceEpoch = randomUUID();
      if (previous !== JSON.stringify(db)) {
        const temp = join(lock, 'projects.json');
        create(temp, JSON.stringify(db, null, 2) + '\n');
        renameSync(temp, summary.registry);
      }
      return { ...summary, applied: true, ...(recovery && { removedSkills: recovery.removeLinks() }) };
    } catch (error) {
      notes.rollback();
      if (created) rmSync(file, { force: true });
      throw error;
    } finally { rmSync(lock, { force: true, recursive: true }); }
  }
  return { preview: { ...summary, applied: false, preference: rule.trim() || null,
    ...(recover && notes.summary.create.includes(notes.summary.area) && { copyToNotes: initial.trim() }), confirm }, apply };
}
