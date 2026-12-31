// Read-only import planner for a personal Markdown library.
// The source is only listed and read. Nothing in it is executed, imported, followed through a
// link or written. A page with a possible credential is withheld together with its text.
// The caller copies only what the owner approved, using the digests reported here.
import { isUtf8 } from 'node:buffer';
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, opendirSync, readSync, realpathSync } from 'node:fs';
import { isAbsolute, posix, resolve, sep } from 'node:path';

// A library over a whole-library limit is refused, never imported in part.
export const limits = Object.freeze({ fileBytes: 512 * 1024, totalBytes: 64 * 1024 * 1024, files: 5000,
  entries: 50000, depth: 16, pathBytes: 1024, issues: 5000 });
const trees = new Map([['areas', 'work'], ['judgment', 'decision'], ['lessons', 'lesson'], ['loops', 'procedure'],
  ['evals', 'check'], ['inbox', 'inbox']]);
export const kinds = Object.freeze([...trees.values(), 'reference']);
const formats = ['structured', 'knowledge', 'generic'];
// Top-level machinery of an earlier system. Its pages are not knowledge and its code is never read.
const tooling = new Set(['kit', 'templates', 'tools', 'config', 'hooks']);
const marker = '.tactpin-notes.json';
const perType = 20;
const perReason = 100;
const unsafe = /[\x00-\x1f\x7f\\\uFFFD]/;
const validArea = id => /^[a-z0-9][a-z0-9-]{0,47}$/.test(id);
const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const sha256 = data => createHash('sha256').update(data).digest('hex');
// An entry that cannot be examined is reported as unreadable. It never stops the scan with a system error.
const stat = path => { try { return lstatSync(path, { throwIfNoEntry: false }); } catch { return undefined; } };
const stem = name => name.replace(/\.md$/i, '');
const isDir = path => stat(path)?.isDirectory() ?? false;

// Sorted names of one directory, or null when it holds more than the remaining budget.
function list(dir, room) {
  const handle = opendirSync(dir);
  try {
    const names = [];
    for (let entry = handle.readSync(); entry; entry = handle.readSync()) {
      if (names.length >= room) return null;
      names.push(entry.name);
    }
    return names.sort(order);
  } finally {
    handle.closeSync();
  }
}

// Named rules only. The matched value is never reported, only the rule and the line.
const mixed = value => /[0-9]/.test(value) && /[A-Za-z]/.test(value);
const secretRules = [
  ['private-key', /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/],
  ['github-token', /(?<![A-Za-z0-9_])(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/],
  ['slack-token', /(?<![A-Za-z0-9])xox[abeprs]-[A-Za-z0-9-]{10,}|hooks\.slack\.com\/services\/[A-Za-z0-9/]{20,}/],
  ['aws-access-key', /(?<![A-Z0-9])(?:AKIA|ASIA)[0-9A-Z]{16}(?![0-9A-Z])/],
  ['api-key', /(?<![A-Za-z0-9_-])(?:sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{35}|(?:sk|rk)_live_[0-9A-Za-z]{16,}|npm_[A-Za-z0-9]{36})/,
    match => mixed(match[0])],
  ['bot-token', /(?<![0-9])[0-9]{8,10}:[A-Za-z0-9_-]{35}(?![A-Za-z0-9_-])/],
  ['jwt', /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ['url-credentials', /[A-Za-z][A-Za-z0-9+.-]{1,15}:\/\/[^\s/:@]{1,64}:[^\s/@]{3,64}@[^\s/]/],
  // An assignment counts only when its value looks generated, not like a phrase or a placeholder.
  ['assigned-secret', /(?:password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key)["'`*_]{0,3}\s{0,3}[:=]\s{0,3}["'`]?([A-Za-z0-9+/_.=-]{16,})/i,
    match => mixed(match[1]) && (match[1].length >= 32 || (/[A-Z]/.test(match[1]) && /[a-z]/.test(match[1])))],
];

export function secretsIn(lines) {
  const found = [];
  for (let n = 0; n < lines.length && found.length < perType; n++) {
    if (lines[n].length < 16) continue;
    for (const [rule, pattern, accept] of secretRules) {
      const match = pattern.exec(lines[n]);
      if (match && (!accept || accept(match))) found.push({ rule, line: n + 1 });
    }
  }
  return found;
}

// Reasons to show a page to the owner before it is applied. Code blocks count here as well.
const reviewRules = [
  ['placeholder', /\{\{[A-Z][A-Z0-9_]{0,40}\}\}/],
  ['absolute-path', /(?:^|[\s"'`[=:])(?:~\/|\/[A-Za-z0-9._-]{1,64}\/|[A-Za-z]:\\)|\$HOME\b|\$\{HOME\}/],
  ['tool-reference', /(?:^|[\s"'`([=:/])(?:tools|scripts|hooks|kit|templates)\/[A-Za-z0-9._-]/],
  ['active-content', /<(?:script|iframe|object|embed)\b/i],
];

function directory(root) {
  try {
    if (typeof root === 'string' && isAbsolute(root) && resolve(root) === root && root !== sep &&
        !/[\x00-\x1f\x7f]/.test(root) && isDir(root) && realpathSync(root) === root) return root;
  } catch { /* refused below */ }
  throw Error('Use an existing, unlinked absolute directory.');
}

// Names are taken from the listing as written, so a folder in another letter case reads the same on every disk.
function detect(root) {
  const names = base => { try { return new Set(list(base, limits.entries) ?? []); } catch { return new Set(); } };
  const count = (base, found) => [...trees.keys()].filter(name => found.has(name) && isDir(base + sep + name)).length;
  const top = names(root), nested = root + sep + 'knowledge';
  if (top.has(marker) && stat(root + sep + marker)?.isFile()) return 'knowledge';
  if (count(root, top) >= 2) return 'structured';
  return top.has('knowledge') && isDir(nested) && count(nested, names(nested)) >= 2 ? 'knowledge' : 'generic';
}

// Segments relative to the library the page belongs to. A 0.5 notes folder nests one under knowledge/.
const library = (format, parts) => (format === 'knowledge' && parts[0] === 'knowledge' ? parts.slice(1) : parts);

function kindOf(format, parts) {
  if (format === 'generic') return 'reference';
  const local = library(format, parts);
  const name = stem(local.at(-1)).toLowerCase();
  if (local.length < 2 || name === 'readme' || name === 'index') return 'reference';
  return trees.get(local[0]) ?? 'reference';
}

// Opens without following a link and without waiting on a pipe, then checks what was opened.
function read(path, seen, limit) {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    return error.code === 'ELOOP' || error.code === 'EMLINK' ? 'symlink' : 'unreadable';
  }
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.dev !== seen.dev || info.ino !== seen.ino) return 'changed';
    if (info.nlink !== 1) return 'hard-link';
    if (info.size > limit) return 'too-large';
    const buffer = Buffer.alloc(info.size + 1);
    let length = 0;
    while (length < buffer.length) {
      const count = readSync(fd, buffer, length, buffer.length - length, null);
      if (!count) break;
      length += count;
    }
    return length === info.size ? buffer.subarray(0, length) : 'changed';
  } catch {
    return 'unreadable';
  } finally {
    closeSync(fd);
  }
}

function walk(root, format, max) {
  const files = [], skipped = [], secrets = [], modes = new Map(), seen = new Set();
  let entries = 0, bytes = 0;
  const skip = (path, reason) => skipped.push({ path, reason });
  function visit(dir, parts) {
    let names;
    try {
      if (realpathSync(dir) !== dir) throw Error('linked');
      names = list(dir, max.entries - entries);
    } catch {
      if (!parts.length) throw Error('Cannot read the selected directory.');
      return skip(parts.join('/'), 'unreadable');
    }
    if (!names) throw Error('Too many entries in the selected library. Choose a narrower folder. Maximum ' + max.entries + '.');
    entries += names.length;
    for (const name of names) {
      const shown = name.normalize('NFC');
      const here = [...parts, shown];
      const path = here.join('/');
      const full = dir + sep + name;
      if (unsafe.test(name) || Buffer.byteLength(path) > max.pathBytes) {
        skip(path.replace(/[\x00-\x1f\x7f\uFFFD]/g, '?').slice(0, 240), 'unsafe-name');
        continue;
      }
      if (name.startsWith('.')) { skip(path, 'hidden'); continue; }
      const info = stat(full);
      if (!info) { skip(path, 'unreadable'); continue; }
      if (info.isSymbolicLink()) { skip(path, 'symlink'); continue; }
      if (info.isDirectory()) {
        const lower = shown.toLowerCase();
        const top = !parts.length || (format === 'knowledge' && parts.length === 1 && parts[0] === 'knowledge');
        if (lower === 'node_modules' || (top && tooling.has(lower))) skip(path, 'tooling');
        else if (format === 'knowledge' && !parts.length && shown === 'review') skip(path, 'generated-view');
        else if (stat(full + sep + '.git')) skip(path, 'nested-repository');
        else if (here.length > max.depth) skip(path, 'too-deep');
        else visit(full, here);
        continue;
      }
      if (!info.isFile()) { skip(path, 'not-regular'); continue; }
      if (!/\.md$/i.test(name)) { skip(path, info.mode & 0o111 ? 'executable' : 'not-markdown'); continue; }
      if (format === 'knowledge' && !parts.length && shown === 'Start.md') { skip(path, 'generated-view'); continue; }
      if (info.nlink !== 1) { skip(path, 'hard-link'); continue; }
      if (info.size > max.fileBytes) { skip(path, 'too-large'); continue; }
      if (seen.has(path)) { skip(path, 'path-collision'); continue; }
      const data = read(full, info, max.fileBytes);
      if (typeof data === 'string') { skip(path, data); continue; }
      // Withheld pages are read too, so they count toward the budget.
      if ((bytes += data.length) > max.totalBytes) throw Error('Split the library before import. Maximum ' + max.totalBytes + ' bytes of Markdown.');
      if (!isUtf8(data) || data.includes(0)) { skip(path, 'not-text'); continue; }
      const text = data.toString('utf8');
      if (text.startsWith('#!')) { skip(path, 'executable'); continue; }
      const lines = text.split(/\r?\n/);
      const found = secretsIn(lines);
      if (found.length) {
        skip(path, 'possible-secret');
        for (const hit of found) secrets.push({ path, ...hit });
        continue;
      }
      if (files.length >= max.files) throw Error('Split the library before import. Maximum ' + max.files + ' pages.');
      seen.add(path);
      modes.set(path, info.mode);
      files.push({ path, hash: sha256(data), bytes: data.length, text, kind: kindOf(format, here), area: '', review: false });
    }
  }
  visit(root, []);
  return { files, skipped, secrets, modes };
}

function frontMatter(lines) {
  if (lines[0]?.trimEnd() !== '---') return { end: 0 };
  for (let i = 1; i < Math.min(lines.length, 200); i++) {
    const line = lines[i].trimEnd();
    if (line !== '---' && line !== '...') continue;
    let area;
    for (const row of lines.slice(1, i)) {
      const match = row.length <= 200 && /^area:[ \t]*(.*)$/.exec(row);
      if (match) area = match[1].replace(/[ \t]#.*$/, '').trim().replace(/^(["'])(.*)\1$/, '$2') || undefined;
    }
    return { end: i + 1, area };
  }
  return { end: 0 };
}

// Blanks inline code spans in one pass, keeping every column where it was.
function stripCode(line) {
  if (!line.includes('`')) return line;
  const runs = [];
  for (let i = 0; i < line.length;) {
    if (line[i] !== '`') { i++; continue; }
    let j = i;
    while (line[j] === '`') j++;
    runs.push([i, j - i]);
    i = j;
  }
  const later = new Map(), next = [];
  for (let k = runs.length - 1; k >= 0; k--) {
    next[k] = later.get(runs[k][1]) ?? -1;
    later.set(runs[k][1], k);
  }
  let out = '', from = 0;
  for (let k = 0; k < runs.length;) {
    const close = next[k];
    if (close === -1) { k++; continue; }
    const end = runs[close][0] + runs[close][1];
    out += line.slice(from, runs[k][0]) + ' '.repeat(end - runs[k][0]);
    from = end;
    k = close + 1;
  }
  return out + line.slice(from);
}

// First index of a mark at or after a position. The marks are listed once, so a hostile line cannot force rescans.
function finder(text, mark) {
  let found;
  return from => {
    if (!found) {
      found = [];
      for (let i = text.indexOf(mark); i !== -1; i = text.indexOf(mark, i + 1)) found.push(i);
    }
    let low = 0, high = found.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (found[middle] < from) low = middle + 1; else high = middle;
    }
    return low < found.length ? found[low] : -1;
  };
}

function destination(text, at, find) {
  let i = at;
  while (text[i] === ' ' && i - at < 8) i++;
  const begin = i;
  let target;
  if (text[i] === '<') {
    const end = find.angle(i + 1);
    if (end === -1 || end - i > 2048) return null;
    target = text.slice(i + 1, end);
    i = end + 1;
  } else {
    let depth = 0;
    for (; i < text.length; i++) {
      const c = text[i];
      if (c === '\\') { i++; continue; }
      if (c === '(') { if (++depth > 8) return null; } else if (c === ')') { if (!depth) break; depth--; } else if (c === ' ' || c === '\t') break;
      if (i - begin > 2048) return null;
    }
    if (depth) return null;
    target = text.slice(begin, i);
  }
  const close = find.paren(i);
  if (close === -1 || close - i > 1024) return null;
  // A written path with spaces is not standard, but it is common. A quoted title is.
  const rest = text.slice(i, close).trim();
  if (rest && text[begin] !== '<' && !/^["'(]/.test(rest)) target = text.slice(begin, close).trim();
  return { target, end: close };
}

function inline(text, line, found) {
  const find = { wiki: finder(text, ']]'), angle: finder(text, '>'), paren: finder(text, ')') };
  const open = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') { i++; continue; }
    if (c === '[') {
      if (text[i + 1] === '[') {
        const end = find.wiki(i + 2);
        if (end !== -1 && end - i <= 1026) {
          found.push({ line, wiki: true, embed: text[i - 1] === '!', target: text.slice(i + 2, end) });
          i = end + 1;
          continue;
        }
      }
      open.push(i);
    } else if (c === ']') {
      const start = open.pop();
      if (start === undefined || text[i + 1] !== '(') continue;
      const link = destination(text, i + 2, find);
      if (!link) continue;
      found.push({ line, embed: text[start - 1] === '!', target: link.target });
      i = link.end;
    }
  }
}

const definition = /^ {0,3}\[(?!\^)[^\]]{1,200}\]:[ \t]*(<[^<>]{1,2048}>|\S{1,2048})[ \t]*(?:(?:"[^"]{0,500}"|'[^']{0,500}'|\([^()]{0,500}\))[ \t]*)?$/;

// Links outside front matter, fenced blocks and inline code. Definitions count once, where they are written.
function linksIn(lines, start) {
  const found = [];
  let fence = null;
  for (let n = start; n < lines.length; n++) {
    const raw = lines[n];
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(raw)?.[1];
    if (mark && !fence) { fence = mark; continue; }
    if (mark && mark[0] === fence[0] && mark.length >= fence.length) { fence = null; continue; }
    if (fence || !raw.includes('[')) continue;
    const match = definition.exec(raw);
    if (match) found.push({ line: n + 1, target: match[1] });
    else inline(stripCode(raw), n + 1, found);
  }
  return found;
}

function index(files, skipped) {
  const byPath = new Map(), byLower = new Map(), byStem = new Map(), byStemLower = new Map(), dirs = new Set();
  const push = (map, key, value) => { if (!map.has(key)) map.set(key, []); map.get(key).push(value); };
  for (const { path } of files) {
    byPath.set(path, path);
    push(byLower, path.toLowerCase(), path);
    const name = stem(posix.basename(path));
    push(byStem, name, path);
    push(byStemLower, name.toLowerCase(), path);
    for (let dir = posix.dirname(path); dir !== '.'; dir = posix.dirname(dir)) dirs.add(dir);
  }
  const excluded = new Set(skipped.map(row => row.path));
  const excludedNames = new Set(skipped.map(row => posix.basename(row.path)));
  // True for a skipped entry and for anything below a folder that was not opened.
  // Nothing listed is this long or this deep, so an oversized target is not walked.
  const outside = path => {
    if (path.length > limits.pathBytes || path.split('/', limits.depth + 3).length > limits.depth + 2) return false;
    for (let p = path; p !== '.' && p !== '/'; p = posix.dirname(p)) if (excluded.has(p)) return true;
    return false;
  };
  return { byPath, byLower, byStem, byStemLower, dirs, excludedNames, outside };
}

function lookup(ix, path) {
  const q = path.replace(/\/+$/, '');
  if (!q || q === '.') return { ok: true };
  for (const candidate of [q, q + '.md']) if (ix.byPath.has(candidate)) return { ok: true, to: candidate };
  if (ix.dirs.has(q)) {
    const page = ['README.md', 'readme.md', 'index.md'].map(name => q + '/' + name).find(p => ix.byPath.has(p));
    return { ok: true, to: page };
  }
  if (ix.outside(q) || ix.outside(q + '.md')) return { type: 'excluded-link' };
  for (const candidate of [q, q + '.md']) {
    const close = ix.byLower.get(candidate.toLowerCase());
    if (close) return { type: 'case-link', to: close.length === 1 ? close[0] : undefined };
  }
  return { type: 'broken-link' };
}

// Of pages that share a name, the one whose folder is the fewest steps from the linking page. A tie names none.
function nearest(from, paths) {
  if (paths.length === 1) return paths[0];
  const here = from.split('/').slice(0, -1);
  let best = Infinity, found;
  for (const path of paths) {
    const there = path.split('/').slice(0, -1);
    let same = 0;
    while (same < here.length && same < there.length && here[same] === there[same]) same++;
    const steps = here.length + there.length - 2 * same;
    if (steps < best) { best = steps; found = path; } else if (steps === best) found = undefined;
  }
  return found;
}

function byName(ix, from, page) {
  const hits = ix.byStem.get(page) ?? ix.byStemLower.get(page.toLowerCase());
  if (!hits) return null;
  const to = nearest(from, hits);
  return to ? { ok: true, to } : { type: 'ambiguous-link' };
}

// A wiki link names a page by path or by its name alone. A table cell may escape the alias bar.
// Names are resolved once per linking page, so repeated links to a common name stay cheap.
function resolveWiki(ix, from, raw, memo) {
  const name = raw.split('|')[0].replace(/\\$/, '').split('#')[0].split('^')[0].trim().normalize('NFC');
  if (!name) return { anchor: true };
  if (unsafe.test(name)) return { type: 'broken-link' };
  const page = stem(name);
  const within = path => path !== '..' && !path.startsWith('../');
  // A path is read from the top of the library, then from the folder of the page that links.
  const near = posix.normalize(posix.join(posix.dirname(from), page));
  const clean = [posix.normalize(page.replace(/^\/+/, '')), near].find(within);
  if (clean === undefined) return { type: 'outside-link' };
  if (page.includes('/')) {
    for (const candidate of [clean, near]) if (within(candidate) && ix.byPath.has(candidate + '.md')) return { ok: true, to: candidate + '.md' };
  } else {
    if (!memo.has(page)) memo.set(page, byName(ix, from, page));
    if (memo.get(page)) return memo.get(page);
  }
  // No page has this name. An attachment is found by its file name wherever it sits.
  if (/\.[A-Za-z0-9]{1,8}$/.test(name) && !/\.md$/i.test(name)) {
    return { type: ix.excludedNames.has(posix.basename(name)) || ix.outside(clean) ? 'excluded-link' : 'broken-link' };
  }
  if (page.includes('/')) return lookup(ix, clean);
  return { type: ix.excludedNames.has(page + '.md') ? 'excluded-link' : 'broken-link' };
}

function resolveLink(ix, from, raw) {
  const target = raw.trim().replace(/^<(.*)>$/, '$1').trim().replace(/\\([!-/:-@[-`{-~])/g, '$1');
  if (!target) return { anchor: true };
  if (target.startsWith('#')) return { anchor: true };
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(target)?.[1].toLowerCase();
  if (scheme) {
    if (scheme.length === 1 || scheme === 'file') return { type: 'absolute-link' };
    if (['javascript', 'data', 'vbscript'].includes(scheme)) return { type: 'unsafe-link' };
    return { external: true };
  }
  if (target.startsWith('//')) return { external: true };
  if (target.startsWith('~')) return { type: 'absolute-link' };
  let path = target.split('#')[0].split('?')[0];
  try { path = decodeURIComponent(path); } catch { /* keep the written form */ }
  path = path.normalize('NFC');
  if (!path) return { anchor: true };
  if (path.startsWith('/')) {
    // Some tools resolve a leading slash from the library root. Anything else is a machine path.
    const found = lookup(ix, posix.normalize(path.replace(/^\/+/, '')));
    return found.ok ? found : { type: 'absolute-link' };
  }
  const joined = posix.normalize(posix.join(posix.dirname(from), path));
  if (joined === '..' || joined.startsWith('../')) return { type: 'outside-link' };
  return lookup(ix, joined);
}

// The target is repeated only when it names something inside the library.
const quoted = new Set(['broken-link', 'excluded-link', 'ambiguous-link', 'case-link', 'embed']);
const brief = text => text.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 200);

function inferArea(format, file, known, front, out, inbound, areaOf) {
  if (front.area !== undefined) {
    const id = front.area.toLowerCase();
    return known.has(id) ? { area: id } : { area: '', issue: 'unknown-area' };
  }
  const local = library(format, file.path.split('/'));
  const folders = local.slice(trees.has(local[0]) && local.length > 1 ? 1 : 0, -1);
  for (const folder of folders) if (known.has(folder.toLowerCase())) return { area: folder.toLowerCase() };
  const name = stem(local.at(-1)).replace(/\.tactpin$/i, '').toLowerCase();
  if (known.has(name)) return { area: name };
  let best = '';
  for (const id of known) {
    if (id.length > best.length && name.startsWith(id) && /[-_. ]/.test(name[id.length] ?? '')) best = id;
  }
  if (best) return { area: best };
  // A page at the top of the library is shared by position. Links alone do not move it into one area.
  if (local.length < 2) return { area: '' };
  // The areas a page points to decide first. A page that names two areas belongs to neither.
  for (const linked of [out.get(file.path), inbound.get(file.path)]) {
    const areas = new Set([...(linked ?? [])].map(path => areaOf.get(path)).filter(Boolean));
    if (areas.size) return { area: areas.size === 1 ? [...areas][0] : '' };
  }
  return { area: '' };
}

export function scanLibrary(root, format = 'auto', tighten = {}) {
  directory(root);
  const chosen = format === 'auto' ? detect(root) : format === 'v0.5' ? 'knowledge' : format;
  if (!formats.includes(chosen)) throw Error('Choose a format: auto, structured, knowledge or generic.');
  // A caller can only tighten a limit, for a smaller budget or a test.
  const max = Object.fromEntries(Object.entries(limits).map(([key, value]) =>
    [key, Number.isSafeInteger(tighten?.[key]) && tighten[key] > 0 ? Math.min(value, tighten[key]) : value]));
  const { files, skipped, secrets, modes } = walk(root, chosen, max);
  files.sort((a, b) => order(a.path, b.path));
  skipped.sort((a, b) => order(a.path, b.path) || order(a.reason, b.reason));
  secrets.sort((a, b) => order(a.path, b.path) || a.line - b.line || order(a.rule, b.rule));

  const issues = [], flagged = new Set(), counted = new Map();
  let omitted = 0;
  function report(path, type, line, target) {
    flagged.add(path);
    const key = path + '\n' + type;
    const count = (counted.get(key) ?? 0) + 1;
    counted.set(key, count);
    if (count > perType || issues.length >= max.issues) return void omitted++;
    issues.push({ path, type, ...(line && { line }), ...(target !== undefined && quoted.has(type) && { target: brief(target) }) });
  }

  // Two names that differ only by letter case cannot both exist on every disk.
  const lower = new Map();
  for (const { path } of files) lower.set(path.toLowerCase(), [...(lower.get(path.toLowerCase()) ?? []), path]);
  for (const group of lower.values()) if (group.length > 1) for (const path of group) report(path, 'path-collision');

  const ix = index(files, skipped);
  const parsed = new Map(), out = new Map(), inbound = new Map();
  const links = { total: 0, internal: 0, external: 0, anchors: 0 };
  for (const file of files) {
    const lines = file.text.split(/\r?\n/);
    if (lines[0].charCodeAt(0) === 0xFEFF) lines[0] = lines[0].slice(1);
    const front = frontMatter(lines);
    parsed.set(file.path, front);
    if (modes.get(file.path) & 0o111) report(file.path, 'executable-bit');
    const linked = new Set(), absolute = new Set(), memo = new Map();
    for (const link of linksIn(lines, front.end)) {
      links.total++;
      const found = link.wiki ? resolveWiki(ix, file.path, link.target, memo) : resolveLink(ix, file.path, link.target);
      if (found.anchor) { links.anchors++; continue; }
      if (found.external) {
        links.external++;
        if (link.embed) report(file.path, 'embed', link.line);
        continue;
      }
      links.internal++;
      if (found.to) linked.add(found.to);
      if (found.type === 'absolute-link') absolute.add(link.line);
      if (found.type) report(file.path, link.embed && found.type === 'excluded-link' ? 'embed' : found.type, link.line, link.target);
    }
    out.set(file.path, linked);
    for (const to of linked) inbound.set(to, (inbound.get(to) ?? new Set()).add(file.path));
    for (let n = 0; n < lines.length; n++) {
      for (const [type, pattern] of reviewRules) {
        // A link to a machine path is already reported once for its line.
        if (pattern.test(lines[n]) && !(type === 'absolute-path' && absolute.has(n + 1))) report(file.path, type, n + 1);
      }
    }
  }

  // A work page names its area. Other pages follow their folder, their name, then their links.
  const known = new Set(), areaOf = new Map();
  for (const file of files) {
    if (file.kind !== 'work') continue;
    const local = library(chosen, file.path.split('/'));
    const id = (local.length === 2 ? stem(local[1]) : local[1]).toLowerCase();
    if (!validArea(id)) { report(file.path, 'unnamed-area'); continue; }
    file.area = id;
    known.add(id);
    areaOf.set(file.path, id);
  }
  for (const file of files) {
    // A plain Markdown tree names no areas, so none are invented for it.
    if (file.kind === 'work' || chosen === 'generic') continue;
    const found = inferArea(chosen, file, known, parsed.get(file.path), out, inbound, areaOf);
    file.area = found.area;
    if (found.issue) report(file.path, found.issue);
  }
  for (const file of files) file.review = flagged.has(file.path);
  issues.sort((a, b) => order(a.path, b.path) || (a.line ?? 0) - (b.line ?? 0) || order(a.type, b.type) || order(a.target ?? '', b.target ?? ''));
  return { format: chosen, files, skipped, areas: [...known].sort(order), issues, secrets, links, omitted: { issues: omitted } };
}

const relative = path => typeof path === 'string' && !!path && Buffer.byteLength(path) <= limits.pathBytes &&
  !/[\x00-\x1f\x7f\\]/.test(path) && path.split('/').every(part => part && part !== '.' && part !== '..');
const label = value => typeof value === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(value);
const lineNumber = value => value === undefined || (Number.isSafeInteger(value) && value > 0);

// Metadata for approval. It carries no page text and does not depend on where the library was read.
export function transferPlan(scan) {
  const bad = () => Error('Unrecognized scan. Scan the library again.');
  if (!scan || typeof scan !== 'object' || !formats.includes(scan.format) || !Array.isArray(scan.files) ||
      !Array.isArray(scan.skipped) || [scan.issues, scan.secrets].some(list => list !== undefined && !Array.isArray(list))) throw bad();
  if (scan.files.length > limits.files) throw Error('Split the library before import. Maximum ' + limits.files + ' pages.');
  const seen = new Set();
  let bytes = 0;
  const files = scan.files.map(file => {
    if (!file || !relative(file.path) || seen.has(file.path) || typeof file.text !== 'string' ||
        !/^[0-9a-f]{64}$/.test(file.hash) || !Number.isSafeInteger(file.bytes) || !kinds.includes(file.kind) ||
        (file.area !== '' && !validArea(file.area)) || typeof file.review !== 'boolean') throw bad();
    seen.add(file.path);
    if (Buffer.byteLength(file.text) !== file.bytes || sha256(file.text) !== file.hash) {
      throw Error('A scanned page does not match its digest. Scan the library again.');
    }
    bytes += file.bytes;
    return { path: file.path, hash: file.hash, bytes: file.bytes, kind: file.kind, area: file.area, review: file.review };
  }).sort((a, b) => order(a.path, b.path));
  if (bytes > limits.totalBytes) throw Error('Split the library before import. Maximum ' + limits.totalBytes + ' bytes of Markdown.');

  const paths = scan.skipped.map(row => {
    if (!row || typeof row.path !== 'string' || !label(row.reason)) throw bad();
    return { path: row.path, reason: row.reason };
  }).sort((a, b) => order(a.path, b.path) || order(a.reason, b.reason));
  const tally = (rows, key) => Object.fromEntries([...rows.reduce((map, row) => map.set(row[key], (map.get(row[key]) ?? 0) + 1), new Map())]
    .sort((a, b) => order(a[0], b[0])));
  const issues = (scan.issues ?? []).filter(issue => seen.has(issue?.path)).map(issue => {
    if (!label(issue.type) || !lineNumber(issue.line) || (issue.target !== undefined && typeof issue.target !== 'string')) throw bad();
    return { path: issue.path, type: issue.type, ...(issue.line && { line: issue.line }),
      ...(issue.target !== undefined && { target: brief(issue.target) }) };
  }).sort((a, b) => order(a.path, b.path) || (a.line ?? 0) - (b.line ?? 0) || order(a.type, b.type) || order(a.target ?? '', b.target ?? ''));
  const secrets = (scan.secrets ?? []).map(hit => {
    if (!hit || typeof hit.path !== 'string' || !label(hit.rule) || !lineNumber(hit.line)) throw bad();
    return { path: hit.path, rule: hit.rule, line: hit.line };
  }).sort((a, b) => order(a.path, b.path) || a.line - b.line || order(a.rule, b.rule));
  const number = value => (Number.isSafeInteger(value) && value >= 0 ? value : 0);
  const linkIssue = issue => issue.type.endsWith('-link') || issue.type === 'embed';

  const body = {
    format: scan.format,
    counts: { files: files.length, bytes, review: files.filter(file => file.review).length,
      unassigned: files.filter(file => !file.area).length,
      kinds: Object.fromEntries(kinds.map(kind => [kind, files.filter(file => file.kind === kind).length])),
      areas: tally(files.filter(file => file.area), 'area'), excluded: paths.length, secrets: secrets.length },
    areas: [...new Set(files.map(file => file.area).filter(Boolean))].sort(order),
    files,
    exclusions: { reasons: tally(paths, 'reason'), paths },
    secrets,
    links: { total: number(scan.links?.total), internal: number(scan.links?.internal), external: number(scan.links?.external),
      anchors: number(scan.links?.anchors) },
    linkIssues: issues.filter(linkIssue),
    reviewIssues: issues.filter(issue => !linkIssue(issue)),
    omitted: { issues: number(scan.omitted?.issues) },
  };
  // The digest binds every exclusion. The list shows the first rows of each reason, the counts stay exact.
  const digest = sha256(JSON.stringify(body));
  const shown = new Map();
  const listed = paths.filter(row => shown.set(row.reason, (shown.get(row.reason) ?? 0) + 1).get(row.reason) <= perReason);
  return { ...body, exclusions: { reasons: body.exclusions.reasons, paths: listed },
    omitted: { ...body.omitted, exclusions: paths.length - listed.length }, digest };
}
