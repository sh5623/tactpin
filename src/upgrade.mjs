// Copy a 0.6–0.8 workspace to a new English layout. Never move or edit the old folder.
// Device-only registrations cannot travel with the copy.
import { dirname, join } from 'node:path';
import { readdirSync, readFileSync } from 'node:fs';
import { isUtf8 } from 'node:buffer';
import {
  checkRoot,
  digest,
  exclusive,
  inside,
  ledgerName,
  persist,
  read,
  release,
  restore,
  runtimePlan,
  sha,
  stat,
} from './vault.mjs';
import { overlaps, plainFile } from './projects.mjs';
import { buildPages, groupFolder, labels, locate } from './pages.mjs';
import { restoreGrants } from './library.mjs';
import { readLive } from './live.mjs';

// 0.7 added editable Inbox pages. Handwritten Markdown can be unregistered
// until triage. Walk it explicitly instead of relying on ledger rows alone.
function copyInbox(from, state, copy) {
  let count = 0;
  const pages = new Set();
  function walk(folder, depth) {
    const dir = inside(from, folder);
    if (!stat(dir)?.isDirectory() || depth > 16) throw Error('Unexpected or linked Inbox directory.');
    for (const name of readdirSync(dir).sort()) {
      if (name.startsWith('.')) continue;
      const key = folder + '/' + name;
      const file = inside(from, key);
      const entry = stat(file);
      if (entry?.isDirectory()) {
        walk(key, depth + 1);
        continue;
      }
      if (!entry?.isFile() || entry.nlink !== 1) throw Error('Unexpected or linked Inbox entry.');
      if (!/\.md$/i.test(name) || key === 'Inbox/README.md') continue;
      if (key.toLowerCase() === 'inbox/readme.md') throw Error('Review the Inbox introduction name collision.');
      copy(key, key);
      pages.add(key.normalize());
      count++;
    }
  }
  if (stat(inside(from, 'Inbox'))) walk('Inbox', 0);
  for (const memo of state.memos) {
    if (!memo.imported && !pages.has(memo.page.normalize()))
      throw Error('Missing or invalid Inbox memo. Check the original folder.');
  }
  return count;
}

export function prepareUpgrade(d, { from, root, confirm, ...rest }) {
  if (Object.keys(rest).length || !from || !root) throw Error('Use upgrade with from and an unused root.');
  checkRoot(d, from);
  checkRoot(d, root);
  if (overlaps(root, from) || stat(root) || !stat(dirname(root))?.isDirectory())
    throw Error('Choose a separate, unused destination under an existing folder.');
  const registry = plainFile(d.registry) ? read(d.registry) : null;
  const meta = registry === null ? null : JSON.parse(registry);
  if (registry !== null && (!meta || typeof meta !== 'object' || Array.isArray(meta)))
    throw Error('Invalid local registration. Inspect your backup.');
  if (
    meta &&
    (meta.root !== from ||
      !Array.isArray(meta.connections) ||
      meta.connections.some((c) => c.delivery !== 'manual' || c.host !== 'local') ||
      meta.sources?.length)
  )
    throw Error(
      'Keep your active connections intact. Use a detached copy in an empty profile or disconnect with the previous CLI.',
    );
  const { state: s, hash } = restore(from);
  const raw = read(inside(from, ledgerName));
  const schema = JSON.parse(raw).schema;
  if (sha(raw) !== hash || (meta && meta.hash !== hash) || ![6, 7, 8, 9].includes(schema))
    throw Error('Use an intact 0.6, 0.7 or 0.8 workspace and matching registration.');
  locate(from, s);
  const references = restoreGrants(from, s);
  // Resolve the live blocks before remapping any old paths. Bind the preview
  // and the copied bytes to the same work notes, including unshared text.
  const liveWorks = new Set(s.live.map(row => row.work));
  const notes = new Map(s.works.filter(w => liveWorks.has(w.id))
    .map(w => [w.id, sha(read(inside(from, w.note), 2 * 1024 * 1024))]));
  s.readings = readLive(from, s);
  const writes = [],
    destinations = new Set();
  const copy = (source, key, expected) => {
    const id = key.toLowerCase().normalize();
    if (destinations.has(id)) throw Error('Overlapping pages. Review the source copy.');
    destinations.add(id);
    inside(root, key);
    const file = inside(from, source);
    if (!plainFile(file) || stat(file).size > 128 * 1024 * 1024) throw Error('Missing or oversized upgrade page.');
    const raw = readFileSync(file);
    if (!isUtf8(raw) || raw.includes(0)) throw Error('Expected an intact UTF-8 Markdown page.');
    const body = raw.toString('utf8');
    if (expected && sha(body) !== expected) throw Error('Source changed while preparing upgrade.');
    writes.push({ key, old: null, body });
    return key;
  };
  for (const work of s.works) {
    const parts = work.note.split('/');
    const folder = parts.slice(1, -1).map(groupFolder);
    const name = parts.at(-1);
    work.note = copy(work.note, join('Work', ...folder, name), notes.get(work.id));
  }
  const inboxFiles = schema >= 8 ? copyInbox(from, s, copy) : 0;
  // Preserve immutable edition numbers. Flattening the current library into
  // the first directory would destroy history and misroute future updates.
  const pages = new Map();
  for (const lib of s.libraries) {
    const editions = [...(lib.editions ?? []), lib];
    for (const [index, item] of editions.entries()) {
      const folder = index === 0 ? lib.id : lib.id + '.v' + (index + 1);
      const old = join(labels(s).refs, folder);
      if (item.id !== lib.id || (item.edition ?? 1) !== index + 1 || item.index !== old + '/_index.md')
        throw Error('Unexpected legacy source edition.');
      const remap = (key, expected) => {
        if (!key.startsWith(old + '/')) throw Error('Unexpected legacy source path.');
        return copy(key, join('Sources', folder, key.slice(old.length + 1)), expected);
      };
      for (const target of item.targets ?? []) {
        const work = s.works.find((w) => w.id === target.work);
        if (work) target.note = work.note;
      }
      item.index = remap(item.index, item.indexHash);
      for (const f of item.files) {
        const page = remap(f.page, f.hash);
        pages.set(f.page.normalize(), { page, library: lib.id, key: f.key });
        f.page = page;
      }
    }
  }
  for (const memo of s.memos) {
    if (!memo.imported) continue;
    const match = pages.get(memo.page.normalize());
    if (!match || match.library !== memo.imported.library || match.key !== memo.imported.key)
      throw Error('Invalid imported memo reference.');
    memo.page = match.page;
  }
  const backup = meta ? join(d.device, 'before-0.9-' + digest(registry).slice(0, 16) + '.json') : null;
  s.layout = 'english';
  s.views = {};
  s.sequence++;
  buildPages(s, root, writes);
  const runtime = runtimePlan(d);
  const details = {
    from,
    root,
    runtime: d.runtime,
    schema,
    backup,
    connections: [],
    inboxFiles,
    works: s.works,
    libraries: s.libraries.map((l) => ({
      id: l.id,
      index: l.index,
      files: l.files.length,
      editions: (l.editions?.length ?? 0) + 1,
    })),
    active: s.rules.filter((r) => r.active),
    references,
    guides: s.guides,
    liveBindings: s.live,
    readings: s.readings,
    files: writes.map((w) => w.key),
    scope:
      'Copies registered notes, live blocks and guides, archived editions and visible Inbox Markdown from 0.7 and 0.8. Generated views including Inbox/README.md are rebuilt. Other files and edited views stay in the original folder. Reconnect hosts after review.',
  };
  const token = digest([release, d.home, runtime.digest, hash, registry, details, writes.map((w) => sha(w.body))]);
  if (!confirm) return { preview: true, action: 'upgrade', details, confirm: token };
  if (confirm !== token) throw Error('Upgrade inputs changed. Preview again.');
  runtime.apply();
  if (backup) {
    if (plainFile(backup)) {
      if (read(backup) !== registry) throw Error('Previous registration backup changed.');
    } else exclusive(backup, registry);
  }
  persist(d, root, s, writes, null, null);
  return { root, runtime: d.runtime, version: release, backup, connections: [], works: s.works };
}
