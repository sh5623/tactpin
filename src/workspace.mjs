import { join, dirname, isAbsolute, resolve } from 'node:path';
import { compose, fingerprint, loadState, writePrivate } from './records.mjs';
import { mapPath, mapText, registry, render, validId, agents } from './projects.mjs';
import { notesPlan, readNote, refreshNotes } from './notes.mjs';

export function library(db, { home, folder, lang }) {
  const directory = folder ?? db.notes?.directory ?? join(home, 'Tactpin');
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
  return { home, ...db.notes, id, initial, base, state, bytes, noteHash: entry.noteHash, excerpt: !!entry.lines,
    projects: [...db.projects, ...(db.spaces ?? [])].filter(p => p.noteHash || p.id === id).map(p => p.id) };
}

export function initialMap(id, rule = '') {
  if (rule && (/[\x00-\x1f\x7f]/.test(rule) || !rule.trim() || Buffer.byteLength(rule) > 500)) {
    throw Error('Use one nonempty line of at most 500 UTF-8 bytes.');
  }
  const text = '# ' + id + '\n' + (rule ? '- ' + rule.trim() + '\n' : '');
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

export function standalone(brain, id, agent = 'claude') {
  const db = registry(brain);
  const entry = db.spaces?.find(s => s.id === id);
  if (!validId(id) || !entry || !db.notes || !agents.includes(agent)) throw Error('No such standalone space. Check the ID or use --project after attaching it.');
  return { brain, id, agent, entry, root: db.notes.directory, profile: join(brain, 'spaces', id), standalone: true };
}

export function noteStatus(bound) {
  const { brain, entry, id } = bound;
  const db = registry(brain);
  if (!db.notes || !entry.noteHash) return { state: 'unlinked' };
  const info = { file: join(db.notes.directory, 'areas', id + '.md'), lines: entry.lines ?? null };
  try {
    const note = readNote({ home: dirname(brain), directory: db.notes.directory, id });
    return { ...info, state: fingerprint(note.trim()) === entry.noteHash ? 'reviewed' : 'pending' };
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

function selectedLines(source, ranges) {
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

export function reviewMap(bound, { confirm, lines }) {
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
  const source = privateEdit ? stored : draft;
  if (lines === '') throw Error('Use --lines with a nonempty selection.');
  const text = selectedLines(source, lines);
  if (!text || text.includes('\0') || /^example:\s*true\s*$/mi.test(text)) throw Error('Empty or example note. Choose a real excerpt.');
  const state = loadState(brain, id);
  const body = compose(text, state);
  // Measure the actual rendered header and every currently approved correction.
  const bytes = Buffer.byteLength(render(id, 'x').hookSpecificOutput.additionalContext) - 1 + Buffer.byteLength(body);
  if (bytes > 3000) throw Error('Context needs ' + bytes + ' of 3000 UTF-8 bytes. Select a shorter excerpt with --lines 1-3,8. Full notes stay on disk.');
  const outgoing = render(id, body).hookSpecificOutput.additionalContext;
  const review = { id, agent: bound.agent, checkout: bound.root, agents: entry.agents, text,
    source: privateEdit || !visible ? file : join(db.notes.directory, 'areas', id + '.md'),
    previous: privateEdit ? null : stored, lines: lines ?? null, sourceBytes: Buffer.byteLength(source),
    bytes, budget: 3000, outgoing: outgoing.slice(outgoing.indexOf('\n') + 1) };
  const expected = fingerprint('map', entry, review, draft, stored, state).slice(0, 24);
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
  writePrivate(file, text + '\n');
  try { writePrivate(join(brain, 'projects.json'), JSON.stringify(db, null, 2) + '\n'); }
  catch (error) { writePrivate(file, stored + '\n'); throw error; }
  return { id, approved: true, bytes, warnings: refreshProject(brain, id) };
}
