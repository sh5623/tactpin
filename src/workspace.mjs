import { join, dirname, isAbsolute, resolve } from 'node:path';
import { lstatSync, realpathSync } from 'node:fs';
import { active, compose, fingerprint, loadState, writePrivate } from './records.mjs';
import { directory as checkedDirectory, knowledgeDraft, expandKnowledge, markdown } from './migration.mjs';
import { mapPath, mapText, registry, render, validId, agents } from './projects.mjs';
import { notesPlan, readNote, refreshNotes } from './notes.mjs';
import { suggestFolder } from './onboarding.mjs';

export function library(db, { home, folder, lang }) {
  const directory = folder ?? db.notes?.directory ?? suggestFolder(home);
  if (!isAbsolute(directory) || directory !== resolve(directory)) throw Error('Choose an absolute notes folder.');
  if (db.notes && directory !== db.notes.directory) throw Error('This home already has a notes folder. Use its original path.');
  const locale = lang ?? db.notes?.lang ?? 'en';
  if (!['ko','en'].includes(locale)) throw Error('Use --lang ko or --lang en.');
  return { directory, lang: locale };
}

function noteOptions(db, entry, home, initial, base, state) {
  const id = entry.id;
  const body = compose(base, state);
  const bytes = Buffer.byteLength(render(id, body).hookSpecificOutput.additionalContext);
  let knowledgePending = false;
  if (entry.knowledge) {
    try { knowledgePending = entry.knowledgeApproval !== knowledgeDraft(db.notes.directory, entry.knowledge).hash; }
    catch { knowledgePending = true; }
  }
  return { home, ...db.notes, id, title: entry.title, initial, base, state, bytes, noteHash: entry.noteHash,
    knowledge: entry.knowledge, hasLibrary: !!db.library, knowledgePending, excerpt: !!entry.lines,
    projects: [...db.projects, ...(db.spaces ?? [])].filter(p => p.noteHash || p.id === id).map(p => p.id) };
}

export function initialMap(id, rule = '', title) {
  if (rule && (/[\x00-\x1f\x7f]/.test(rule) || !rule.trim() || Buffer.byteLength(rule) > 500)) {
    throw Error('Use one nonempty line of at most 500 UTF-8 bytes.');
  }
  const text = '# ' + (title || id) + '\n' + (rule ? '- ' + rule.trim() + '\n' : '');
  render(id, text.trim());
  return text;
}

// The full editable note lives outside the runtime. Only an approved excerpt reaches hooks.
export function planNotes(db, entry, home, initial, state, exclude, previous) {
  const base = initial.trim();
  const known = !![...previous.projects, ...(previous.spaces ?? [])].find(p => p.id === entry.id)?.noteHash;
  if (!entry.noteHash) entry.noteHash = fingerprint(initial.trim());
  return notesPlan({ ...noteOptions(db, entry, home, initial, base, state), exclude,
    requireExisting: known, requireNew: !known, requireNewFolder: !previous.notes, requireFolder: !!previous.notes });
}

export function standalone(brain, id, agent = 'claude', expected) {
  const db = registry(brain);
  const entry = db.spaces?.find(s => s.id === id);
  if (!validId(id) || !entry || !db.notes || !agents.includes(agent)) throw Error('No such standalone space. Check the ID or use --project after attaching it.');
  const link = db.transitions?.find(t => t.id === id && t.agent === agent && t.binding &&
    t.epoch === entry.spaceEpoch && (expected === undefined || t.binding === expected));
  if (expected !== undefined && !link) throw Error('This standalone bot link has expired.');
  if (link && expected !== undefined) validateSpaceBot(link, id);
  return { brain, id, agent, entry, root: db.notes.directory, profile: join(brain, 'spaces', id), standalone: true,
    manual: true, lang: db.notes.lang, epoch: entry.spaceEpoch, spaceBot: link, binding: link?.binding };
}

export function validateSpaceBot(link, id) {
  if (!link || !link.key || !link.binding || !link.digest) throw Error('Link the chosen bot to this space with transition first.');
  const dir = link.directory;
  const s = lstatSync(dir, { bigint: true });
  if (!s.isDirectory() || realpathSync(dir) !== dir || Number(s.uid) !== process.getuid() ||
      (s.mode & 0o022n) || [s.dev, s.ino, s.birthtimeNs].join('/') !== link.key ||
      fingerprint(markdown(join(dir, 'skills', 'tactpin-space-' + id, 'SKILL.md'))) !== link.digest) {
    throw Error('Standalone bot folder or skill changed. Review the transition.');
  }
}

export function noteStatus(bound) {
  const { brain, entry, id } = bound;
  const db = registry(brain);
  if (!db.notes || !entry.noteHash) return { state: 'unlinked' };
  const info = { file: join(db.notes.directory, 'areas', id + '.md'), lines: entry.lines ?? null };
  try {
    const note = readNote({ home: dirname(brain), directory: db.notes.directory, id });
    let ready = fingerprint(note.trim()) === entry.noteHash;
    if (entry.knowledge) {
      const pages = knowledgeDraft(db.notes.directory, entry.knowledge);
      info.knowledge = { directory: pages.root, common: pages.common?.path, area: pages.area.path };
      ready &&= pages.hash === entry.knowledgeApproval;
    }
    return { ...info, state: ready ? 'reviewed' : 'pending' };
  } catch { return { ...info, state: 'unavailable' }; }
}

export function refreshProject(brain, id) {
  try {
    const db = registry(brain);
    const entry = [...db.projects, ...(db.spaces ?? [])].find(p => p.id === id);
    if (!db.notes || !entry?.noteHash) return [];
    const base = mapText(brain, id);
    if (fingerprint(base) !== entry.base) return ['Review the private snapshot before refreshing the folder.'];
    const state = loadState(brain, id);
    const warnings = refreshNotes(noteOptions(db, entry, dirname(brain), base + '\n', base, state));
    return warnings ?? [];
  } catch { return ['Saved the ledger. Check your notes folder and run refresh.']; }
}

export function selectedLines(source, ranges) {
  if (!ranges) return source.trim();
  if (!/^[1-9]\d{0,5}(-[1-9]\d{0,5})?(,[1-9]\d{0,5}(-[1-9]\d{0,5})?)*$/.test(ranges)) {
    throw Error('Use ordered inclusive line numbers, for example --lines 1-3,8.');
  }
  const lines = source.split(/\r?\n/);
  const result = [];
  let last = 0;
  for (const range of ranges.split(',')) {
    const [start, end = start] = range.split('-').map(Number);
    if (start <= last || end < start || end > lines.length) throw Error('Select existing non-overlapping line ranges in order.');
    result.push(lines.slice(start - 1, end).join('\n'));
    last = end;
  }
  return result.join('\n').trim();
}

function section(body, selection) {
  if (selection === '') throw Error('Use nonempty line ranges or none.');
  return selection === 'none' ? '' : selectedLines(body, selection);
}

export function reviewMap(bound, { confirm, lines, commonLines, noteLines, botHome, codeRoot }) {
  const { brain, id } = bound;
  const db = registry(brain);
  const entry = [...db.projects, ...(db.spaces ?? [])].find(e => e.id === id);
  const file = mapPath(brain, id);
  const stored = mapText(brain, id);
  const visible = db.notes && entry.noteHash;
  const draft = visible ? readNote({ home: dirname(brain), directory: db.notes.directory, id }) : stored;
  const privateEdit = fingerprint(stored) !== entry.base;
  if (privateEdit && visible && fingerprint(draft.trim()) !== entry.noteHash) {
    throw Error('The visible note and private snapshot both changed. Reconcile them before approval.');
  }
  if (!entry.knowledge && [commonLines, noteLines, botHome, codeRoot].some(v => v !== undefined)) {
    throw Error('Only a migrated map accepts common, local overlay and path options.');
  }
  if (privateEdit && entry.knowledge) throw Error('Restore the changed private snapshot before reviewing imported pages.');
  const source = privateEdit ? stored : draft;
  if (lines === '') throw Error('Use --lines with a nonempty selection.');
  let pages, selections;
  let text;
  if (entry.knowledge) {
    const map = entry.knowledge;
    if (botHome !== undefined) map.botHome = checkedDirectory(botHome);
    if (codeRoot !== undefined) map.codeRoot = checkedDirectory(codeRoot);
    pages = knowledgeDraft(db.notes.directory, map);
    if (!pages.common && commonLines !== undefined) throw Error('This work has no shared page.');
    selections = { common: commonLines ?? 'all', area: lines ?? 'all', note: noteLines ?? 'all' };
    const parts = [pages.common && section(pages.common.body, commonLines),
      section(pages.area.body, lines), section(draft, noteLines)];
    text = expandKnowledge(parts.filter(Boolean).join('\n\n'), pages, dirname(brain), map);
  } else text = selectedLines(source, lines);
  if (!text || text.includes('\0') || /^example:\s*true\s*$/mi.test(text)) throw Error('Empty or example note. Choose a real excerpt.');
  const state = loadState(brain, id);
  const body = compose(text, state);
  // Measure the actual rendered header and every currently approved correction.
  const bytes = Buffer.byteLength(render(id, 'x').hookSpecificOutput.additionalContext) - 1 + Buffer.byteLength(body);
  if (bytes > 3000) throw Error('Context needs ' + bytes + ' of 3000 UTF-8 bytes. Select a shorter excerpt with --lines 1-3,8.' +
    (pages ? ' Use --common-lines or --note-lines as needed.' : '') + ' Full notes stay on disk.');
  const outgoing = render(id, body).hookSpecificOutput.additionalContext;
  for (const tag of new Set(active(state).map(i => i.workflow).filter(Boolean))) render(id, compose(text, state, tag));
  const review = { id, agent: bound.agent, checkout: bound.root, agents: entry.agents, text,
    source: privateEdit || !visible ? file : join(db.notes.directory, 'areas', id + '.md'),
    previous: privateEdit ? null : stored, lines: lines ?? null,
    ...(pages && { knowledge: { area: pages.area.path, common: pages.common?.path, selections } }),
    sourceBytes: Buffer.byteLength(source) + Buffer.byteLength(pages?.common?.body ?? '') + Buffer.byteLength(pages?.area?.body ?? ''),
    bytes, budget: 3000, outgoing: outgoing.slice(outgoing.indexOf('\n') + 1) };
  const expected = fingerprint('map', entry, review, draft, stored, state, pages?.hash).slice(0, 24);
  if (!confirm) return { ...review, confirm: expected };
  if (confirm !== expected) throw Error('Map changed since review.');
  entry.base = fingerprint(text);
  if (visible) entry.noteHash = fingerprint(privateEdit ? text : draft.trim());
  if (lines) entry.lines = lines;
  else delete entry.lines;
  if (visible && !privateEdit && readNote({ home: dirname(brain), directory: db.notes.directory, id }) !== draft) {
    throw Error('Map changed since review.');
  }
  if (mapText(brain, id) !== stored) throw Error('Private snapshot changed since review.');
  if (pages) {
    if (knowledgeDraft(db.notes.directory, entry.knowledge).hash !== pages.hash) throw Error('Imported pages changed during review.');
    entry.knowledgeApproval = pages.hash;
    entry.lines = selections;
  }
  writePrivate(file, text + '\n');
  try { writePrivate(join(brain, 'projects.json'), JSON.stringify(db, null, 2) + '\n'); }
  catch (error) { writePrivate(file, stored + '\n'); throw error; }
  return { id, approved: true, bytes, warnings: refreshProject(brain, id) };
}
