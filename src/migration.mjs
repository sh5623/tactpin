// Import only user-selected, ordinary Markdown. No source code or Git configuration is executed.
import { isUtf8 } from 'node:buffer';
import { lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { binding, overlaps, plainFile, registry, validId } from './projects.mjs';
import { profilePath } from './adapter.mjs';
import { fingerprint, mutate, writePrivate } from './records.mjs';
import { readNote } from './notes.mjs';
import { refreshProject } from './workspace.mjs';

const trees = ['areas','judgment','lessons','loops','evals','inbox'];
const stat = file => lstatSync(file, { throwIfNoEntry: false });
const unsafe = /[\x00-\x1f\x7f]/;
export function directory(dir) {
  if (typeof dir !== 'string' || !isAbsolute(dir) || dir === sep || resolve(dir) !== dir || unsafe.test(dir) ||
      !stat(dir)?.isDirectory() || realpathSync(dir) !== dir) throw Error('Use an existing, unlinked absolute directory.');
  return dir;
}
export function markdown(path) {
  if (!plainFile(path) || stat(path).size > 512 * 1024) throw Error('Missing, linked or oversized Markdown page. Maximum 512 KiB per page.');
  const data = readFileSync(path);
  if (!isUtf8(data) || data.includes(0)) throw Error('Expected UTF-8 Markdown.');
  return data.toString('utf8');
}

export function scope(opts, brain) {
  const db = registry(brain);
  const id = opts.space ?? binding(brain, opts.agent, opts.project, profilePath(opts.agent, opts.home, opts.env), opts.binding).id;
  const entry = (opts.space ? db.spaces : db.projects)?.find(row => row.id === id);
  if (!validId(id) || !entry || !db.notes || !entry.noteHash) throw Error('Initialize a space first or use its enrolled checkout.');
  readNote({ home: dirname(brain), directory: db.notes.directory, id });
  return { db, entry, id, target: join(db.notes.directory, 'knowledge') };
}

const tools = new Set(['tools/lint.mjs', 'tools/context.mjs', 'tools/config.json', 'tools/usage.mjs']);
function inventory(root, includeTools = false) {
  let bytes = 0;
  const files = [], skipped = [];
  function visit(relative, depth) {
    if (depth > 16) throw Error('Too many subfolders in the selected library.');
    for (const name of readdirSync(join(root, relative)).sort()) {
      const key = join(relative, name);
      if (name.startsWith('.') || (!depth && !trees.includes(name) && name !== 'README.md' && !(includeTools && name === 'tools'))) {
        if (!depth && !name.startsWith('.')) skipped.push(name);
        continue;
      }
      if (unsafe.test(name) || name.includes('\\')) throw Error('Rename pages with unsafe names first.');
      const file = join(root, key);
      const info = stat(file);
      if (info.isSymbolicLink()) throw Error('Linked content is not imported. Check ' + key);
      if (relative === 'tools' && !tools.has(key)) { skipped.push(key); continue; }
      if (info.isDirectory() && (depth || trees.includes(name) || (includeTools && name === 'tools'))) {
        if (stat(join(file, '.git'))) throw Error('A nested repository needs a separate review.');
        visit(key, depth + 1);
      } else if ((name.toLowerCase().endsWith('.md') || (includeTools && tools.has(key))) && info.isFile()) {
        const body = markdown(file);
        if (/-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:^|\s)(?:gh[pousr]_|github_pat_|sk-proj-|xox[baprs]-)[\w-]{15,}/im.test(body)) {
          throw Error('Review possible credentials before import in ' + key);
        }
        bytes += Buffer.byteLength(body);
        if (bytes > 64 * 1024 * 1024 || files.length >= 5000) throw Error('Split the library before import. Maximum 64 MiB and 5,000 pages.');
        files.push({ key, bytes: Buffer.byteLength(body), hash: fingerprint(body),
          needsReview: /(?:\{\{[A-Z_]+\}\}|(?:^|\s)(?:\/|~\/)|\b(?:tools|scripts)\/|!\[)/m.test(body) });
      } else skipped.push(key);
    }
  }
  visit('', 0);
  if (!files.length) throw Error('No Markdown pages found.');
  return { files, bytes, skipped };
}

function copyPages(src, dest, files, localConfig) {
  const created = [], dirs = [];
  const rollback = () => {
    for (const { path, hash } of created.reverse()) {
      try { if (fingerprint(markdown(path)) === hash) unlinkSync(path); } catch { /* preserve later edits */ }
    }
    for (const dir of dirs.reverse()) {
      try { if (realpathSync(dir) === dir) rmdirSync(dir); } catch { /* preserve nonempty directories */ }
    }
  };
  try {
    mkdirSync(dest, { mode: 0o700 }); dirs.push(dest);
    const seen = new Set();
    for (const { key, hash } of files) {
      const path = join(dest, key);
      let dir = dest;
      for (const part of key.split(sep).slice(0, -1)) {
        dir = join(dir, part);
        if (!seen.has(dir)) {
          mkdirSync(dir, { mode: 0o700 });
          dirs.push(dir);
          seen.add(dir);
        }
      }
      if (realpathSync(dir) !== dir) throw Error('Destination changed. Review again.');
      const text = markdown(join(src, key));
      if (fingerprint(text) !== hash) throw Error('A page changed. Preview the import again.');
      writeFileSync(path, text, { flag: 'wx', mode: 0o600 });
      created.push({ path, hash });
      if (fingerprint(markdown(path)) !== hash) throw Error('Copy did not match the reviewed page.');
    }
    if (localConfig) {
      const path = join(dest, 'tools', 'config.local.json');
      if (realpathSync(dirname(path)) !== dirname(path)) throw Error('Destination changed. Review again.');
      writeFileSync(path, localConfig, { flag: 'wx', mode: 0o600 });
      created.push({ path, hash: fingerprint(localConfig) });
    }
    return rollback;
  } catch (error) { rollback(); throw error; }
}

export function migrate(opts, brain) {
  const run = () => {
    const { db, entry, id, target } = scope(opts, brain);
    const { from, area } = opts;
    if (entry.knowledge) throw Error('This work already has a knowledge map. Edit the local pages and run review-map.');
    if (!validId(area)) throw Error('Choose --area NAME from areas/NAME.md.');
    const root = from !== undefined ? directory(from) : directory(target);
    if (from !== undefined && (db.library || stat(target) || overlaps(root, db.notes.directory) ||
        overlaps(root, brain) || root === dirname(brain))) {
      throw Error('Use a separate source and an unused knowledge folder. Omit --from for a second map in this library.');
    }
    if (from === undefined && !db.library) throw Error('Select an explicit Markdown folder with --from first.');
    if (!from && opts['include-tools']) throw Error('Tools can only be selected on the initial import.');
    const includeTools = !!opts['include-tools'];
    const { files, bytes, skipped } = inventory(root, includeTools);
    const common = opts.common === 'none' ? null : opts.common ??
      (area !== 'common' && files.some(f => f.key === 'areas/common.md') ? 'common' : null);
    if (common && (!validId(common) || area === common)) throw Error('Choose a different common map or --common none.');
    for (const key of [common, area].filter(Boolean)) {
      if (!files.some(f => f.key === 'areas/' + key + '.md')) throw Error('No selected map in areas/.');
    }
    const map = { area, common, ...(opts.codeRoot && { codeRoot: directory(opts.codeRoot) }),
      ...(opts.botHome && { botHome: directory(opts.botHome) }) };
    const localConfig = includeTools && files.some(f => f.key === 'tools/config.json') && (map.botHome || map.codeRoot)
      ? JSON.stringify({ paths: { BOT_HOME: map.botHome, CODE: map.codeRoot } }, null, 2) + '\n' : null;
    const plan = { id, ...(localConfig && { generatedLocalPaths: JSON.parse(localConfig).paths }), action: from ? 'copy-markdown' : 'link-map', source: root, target, map,
      files, bytes, skipped, excluded: ['hidden files', 'other roots', 'unselected files'],
      tools: files.filter(f => tools.has(f.key)).map(f => f.key),
      notice: 'Review every destination and any selected local tools. Existing private config, hooks, bot and scheduler stay untouched. Nothing is executed or automatically approved.',
      next: 'Review the imported maps with review-map. Select --common-lines and --lines if needed.' };
    const confirm = fingerprint('migration', db, plan).slice(0, 24);
    if (!opts.apply) return { ...plan, applied: false, confirm };
    if (opts.confirm !== confirm) throw Error('Source or scope changed. Preview migration and approve the exact file list.');
    const undo = from ? copyPages(root, target, files, localConfig) : null;
    try {
      if (from) {
        if (fingerprint(inventory(root, includeTools).files) !== fingerprint(files)) throw Error('Source changed during migration. Preview again.');
        db.library = { origin: from, files: files.map(({ key, hash }) => ({ key, hash })) };
      }
      entry.knowledge = map;
      writePrivate(join(brain, 'projects.json'), JSON.stringify(db, null, 2) + '\n');
    } catch (error) { undo?.(); throw error; }
    return { id, applied: true, target, map, pages: files.length, copied: !!from, verified: true,
      next: plan.next, warnings: refreshProject(brain, id) };
  };
  return opts.apply ? mutate(brain, run) : run();
}

export function knowledgeDraft(directoryPath, map) {
  const root = directory(join(directoryPath, 'knowledge'));
  const load = key => {
    if (!validId(key)) throw Error('Invalid knowledge page ID.');
    const path = join(root, 'areas', key + '.md');
    const raw = markdown(path);
    const body = raw.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '');
    return { path, body, hash: fingerprint(raw) };
  };
  const common = map.common ? load(map.common) : null;
  const area = load(map.area);
  return { root, common, area, hash: fingerprint(common?.hash, area.hash) };
}

export function expandKnowledge(text, draft, home, map) {
  const paths = { HOME: home, BRAIN: draft.root, BRAIN_NAME: 'knowledge', BOT_HOME: map.botHome, CODE: map.codeRoot };
  return text.replace(/\{\{([A-Z_]+)\}\}/g, (_, key) => {
    const value = Object.hasOwn(paths, key) && paths[key];
    if (!value || !isAbsolute(value) && key !== 'BRAIN_NAME') throw Error('Unresolved path marker ' + key + '. Select a different line or set --bot-home and --code-root during map review.');
    return value;
  });
}
