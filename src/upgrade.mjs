// Copy a 0.6 workspace to a new English layout. Never move or edit the old folder.
// Device-only registrations cannot travel with the copy.
import { dirname, join } from 'node:path';
import { checkRoot, digest, exclusive, inside, ledgerName, persist, read, release, restore, runtimePlan, sha, stat } from './vault.mjs';
import { overlaps, plainFile } from './projects.mjs';
import { buildPages, groupFolder, locate } from './pages.mjs';
import { restoreGrants } from './library.mjs';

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
  if (meta && (meta.root !== from || !Array.isArray(meta.connections) ||
      meta.connections.some(c => c.delivery !== 'manual' || c.host !== 'local') || meta.sources?.length))
    throw Error('Keep your active connections intact. Use a detached copy in an empty profile or disconnect with the previous CLI.');
  const { state: s, hash } = restore(from);
  const schema = JSON.parse(read(inside(from, ledgerName))).schema;
  if ((meta && meta.hash !== hash) || ![6,7].includes(schema))
    throw Error('Use an intact 0.6 workspace and matching registration.');
  locate(from, s);
  const references = restoreGrants(from, s);
  const writes = [], destinations = new Set();
  const copy = (source, key) => {
    const id = key.toLowerCase().normalize();
    if (destinations.has(id)) throw Error('Overlapping pages. Review the source copy.');
    destinations.add(id);
    inside(root, key);
    writes.push({key, old:null, body:read(inside(from, source))});
    return key;
  };
  for (const work of s.works) {
    const parts = work.note.split('/');
    const folder = parts.slice(1, -1).map(groupFolder);
    const name = parts.at(-1);
    work.note = copy(work.note, join('Work', ...folder, name));
  }
  for (const lib of s.libraries) {
    const old = dirname(lib.index);
    const remap = key => {
      if (!key.startsWith(old + '/')) throw Error('Unexpected legacy source path.');
      return copy(key, join('Sources', lib.id, key.slice(old.length + 1)));
    };
    for (const target of lib.targets ?? []) {
      const work = s.works.find(w => w.id === target.work);
      if (work) target.note = work.note;
    }
    lib.index = remap(lib.index);
    for (const f of lib.files) f.page = remap(f.page);
  }
  const backup = meta ? join(d.device, 'before-0.7-' + digest(registry).slice(0,16) + '.json') : null;
  s.layout = 'english';
  s.views = {};
  s.sequence++;
  buildPages(s, root, writes);
  const runtime = runtimePlan(d);
  const details = {
    from, root, runtime: d.runtime, schema, backup, connections: [],
    works: s.works, libraries: s.libraries.map(l => ({id:l.id, index:l.index, files:l.files.length})),
    active: s.rules.filter(r => r.active), references, files: writes.map(w => w.key),
    scope: 'Only registered notes and archived sources are copied. Generated views are rebuilt. Other files stay in the original folder. Reconnect hosts after review.',
  };
  const token = digest([release, d.home, runtime.digest, hash, registry, details, writes.map(w => sha(w.body))]);
  if (!confirm) return {preview:true, action:'upgrade', details, confirm:token};
  if (confirm !== token) throw Error('Upgrade inputs changed. Preview again.');
  runtime.apply();
  if (backup) {
    if (plainFile(backup)) {
      if (read(backup) !== registry) throw Error('Previous registration backup changed.');
    } else exclusive(backup, registry);
  }
  persist(d, root, s, writes, null, null);
  return {root, runtime:d.runtime, version:release, backup, connections:[], works:s.works};
}
