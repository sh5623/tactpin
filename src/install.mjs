import {
  lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { planAdapter } from './adapter.mjs';
import { agents, checkout, mapPath, mapText, overlaps, plainFile, registry, render, validId } from './projects.mjs';
import { name, version } from './identity.mjs';

const source = dirname(fileURLToPath(import.meta.url));
const modules = ['adapter', 'cli', 'identity', 'install', 'projects'].map(n => n + '.mjs');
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

export function plan({ home, env, agent, project, id, remove = false }) {
  if (!agents.includes(agent)) throw Error('Choose exactly one agent: claude or codex.');
  const { brain, runtime } = paths(home);
  const { root, common, identity } = checkout(project);
  if (overlaps(root, source)) throw Error('Select your project, outside the engine checkout.');
  const script = join(runtime, 'cli.mjs');
  const adapter = planAdapter({ agent, home, env, script, remove });
  for (const dir of [brain, runtime, dirname(adapter.file)]) {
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
  if (db.profiles[agent] && db.profiles[agent] !== adapter.file) {
    throw Error('A different profile is registered for this agent. Use the original profile.');
  }
  const match = db.projects.find(p => p.common === common);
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
  if (!match) db.projects.push(entry);
  if (remove) entry.agents = entry.agents.filter(a => a !== agent);
  else if (!entry.agents.includes(agent)) entry.agents.push(agent);
  const keep = remove && db.projects.some(p => p.agents.includes(agent));
  if (remove && !keep) delete db.profiles[agent];
  else db.profiles[agent] = adapter.file;
  const file = mapPath(brain, id);
  if (!remove) {
    for (const area of areas) safeDirectory(join(brain, area));
    if (!match && stat(file)) throw Error('A private map already exists at this name. Choose another id.');
    if (match) render(id, mapText(brain, id));
  }
  const summary = { version, agent, id, checkout: root, engine: runtime, privateMap: file,
    map: match ? 'preserve' : 'create', settings: adapter.file, hook: keep ? 'shared' : adapter.status,
    command: adapter.command, action: remove ? 'disconnect' : 'connect',
    notice: 'Maps can reach the agent provider and logs. Keep approvals enabled for consequential actions. No secrets or standing permissions.' };

  function apply(rule = '') {
    if (rule && (remove || match)) throw Error('Cannot overwrite a map during setup. Edit the private file instead.');
    if (rule && (/[\x00-\x1f\x7f]/.test(rule) || !rule.trim() || Buffer.byteLength(rule) > 500)) {
      throw Error('Use one nonempty line of at most 500 UTF-8 bytes.');
    }
    const initial = '# ' + id + '\n' + (rule ? '- ' + rule.trim() + '\n' : '');
    if (!match) render(id, initial);
    if (!remove) deploy(runtime);
    if (!stat(brain)) {
      mkdirSync(brain, { mode: 0o700 });
      create(join(brain, 'projects.json'), JSON.stringify({ version: 1, profiles: {}, projects: [] }) + '\n');
    }
    const lock = join(brain, '.setup-lock');
    mkdirSync(lock, { mode: 0o700 });
    const temp = join(lock, 'projects.json');
    let created = false;
    try {
      const current = checkout(root);
      if (JSON.stringify(registry(brain)) !== previous || current.common !== common || current.identity !== identity) {
        throw Error('Project registration changed. Plan again.');
      }
      if (!remove) {
        for (const area of areas) mkdir(join(brain, area));
        if (!match) { create(file, initial); created = true; }
      }
      const changed = JSON.stringify(db) !== previous;
      if (changed) create(temp, JSON.stringify(db, null, 2) + '\n');
      // Publish a new mapping last. A half-installed hook has no new data to deliver.
      const receipt = keep ? { changed: false, backup: null } : adapter.apply();
      if (changed) renameSync(temp, join(brain, 'projects.json'));
      created = false;
      return { ...summary, applied: true, registrationChanged: changed, settingsChanged: receipt.changed, backup: receipt.backup };
    } finally {
      if (created) rmSync(file, { force: true });
      rmSync(lock, { recursive: true, force: true });
    }
  }
  return { summary, apply };
}
