// One portable knowledge ledger. The device registration, host grants and lock never travel.
import { commitLocal, recoverBeforeRead, singleWriter } from './recovery.mjs';
import { createHash, randomUUID } from 'node:crypto';
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  rmdirSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { plainFile, overlaps, validId } from './projects.mjs';

export const release = '0.9.0';
const source = dirname(fileURLToPath(import.meta.url));
const modules =
  'tactpin engine vault pages recovery reader session operations documents retirement hook-routes dispatch live brief align inbox upgrade queue library coverage transfer connectors loop stdio adapter projects records routing identity delivery evaluate'
    .split(' ')
    .map((n) => n + '.mjs');
export const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const digest = (data) => sha(JSON.stringify(data));
export const stat = (p) => lstatSync(p, { throwIfNoEntry: false });
export const make = (path) => mkdirSync(path, { recursive: true, mode: 0o700 });
export const exclusive = (p, data) => writeFileSync(p, data, { flag: 'wx', mode: 0o600 });
export const ledgerName = '.tactpin/state.json';

export function safeDir(path) {
  if (!isAbsolute(path) || resolve(path) !== path || path === sep || /[\0\r\n]/.test(path))
    throw Error('Use an absolute local directory.');
  for (let d = path; d !== dirname(d); d = dirname(d)) {
    const s = stat(d);
    if (s && (!s.isDirectory() || stat(join(d, '.git'))))
      throw Error('Keep the folder outside Git and avoid linked directories.');
  }
}

export function inside(root, key) {
  if (
    typeof key !== 'string' ||
    !key ||
    key.split('/').some((n) => !n || n === '.' || n === '..') ||
    /[\x00-\x1f\\]/.test(key)
  )
    throw Error('Invalid page path.');
  const p = join(root, key);
  safeDir(dirname(p));
  if (!p.startsWith(root + sep)) throw Error('Invalid page location.');
  return p;
}

export function read(p, max = 128 * 1024 * 1024) {
  if (!plainFile(p) || stat(p).size > max) throw Error('Missing or oversized local file.');
  return readFileSync(p, 'utf8');
}

function replace(p, body) {
  const tmp = p + '.' + randomUUID() + '.tmp';
  plainFile(p);
  try {
    exclusive(tmp, body);
    renameSync(tmp, p);
  } finally {
    rmSync(tmp, { force: true });
  }
}

export function disk(home) {
  safeDir(home);
  if (realpathSync(home) !== home) throw Error('Use a canonical home path.');
  const base = join(home, '.local/share/tactpin'),
    device = join(base, 'personal');
  const dir = join(base, 'releases', release);
  safeDir(dir);
  safeDir(device);
  return { home, base, device, dir, runtime: join(dir, 'tactpin.mjs'), registry: join(device, 'device.json') };
}

export function checkRoot(d, root) {
  safeDir(root);
  if (overlaps(d.base, root) || overlaps(root, join(d.home, '.tactpin')) || overlaps(root, source))
    throw Error('Use a separate folder for personal work.');
}

export function runtimePlan(d) {
  const contents = modules.map((name) => [name, read(join(source, name))]);
  const current = stat(d.dir);
  if (current)
    for (const [name, body] of contents) {
      if (read(join(d.dir, name)) !== body)
        throw Error('Installed runtime differs. Keep the old release for recovery and inspect before replacing.');
    }
  return {
    digest: digest(contents),
    apply() {
      if (current) return;
      const tmp = d.dir + '.' + randomUUID();
      make(tmp);
      try {
        for (const [name, body] of contents) exclusive(join(tmp, name), body);
        if (stat(d.dir)) throw Error('Install changed. Preview again.');
        renameSync(tmp, d.dir);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    },
  };
}

function load(root, expected) {
  const raw = read(inside(root, ledgerName));
  const hash = sha(raw);
  if (expected && hash !== expected) throw Error('Local ledger changed. Inspect your backup before reconnecting.');
  const s = JSON.parse(raw);
  const fields = [
    'works',
    'rules',
    'tasks',
    'events',
    'exceptions',
    'questions',
    'libraries',
    'grants',
    'dispatches',
  ];
  if (
    ![6, 7, 8, 9, 10].includes(s.schema) ||
    (s.schema===10 && !Array.isArray(s.documents)) ||
    !['ko', 'en'].includes(s.lang) ||
    !fields.every((f) => Array.isArray(s[f])) ||
    (s.schema >= 9 &&
      (!Array.isArray(s.guides) ||
        !Array.isArray(s.live) ||
        !s.guides.every(
          (g) =>
            validId(g.work) &&
            Array.isArray(g.items) &&
            Array.isArray(g.required) &&
            Array.isArray(g.requiredRules) &&
            s.works.some((w) => w.id === g.work),
        ) ||
        !s.live.every(
          (d) =>
            validId(d.work) &&
            validId(d.id) &&
            typeof d.title === 'string' &&
            ['reference', 'choice'].includes(d.kind) &&
            s.works.some((w) => w.id === d.work),
        ) ||
        new Set(s.guides.map((g) => g.work)).size !== s.guides.length ||
        new Set(s.live.map((d) => d.work + '/' + d.id)).size !== s.live.length)) ||
    !s.works.every((w) => validId(w.id) && typeof w.title === 'string' && typeof w.note === 'string') ||
    new Set(s.works.map((w) => w.id)).size !== s.works.length ||
    !s.libraries.every(
      (l) =>
        validId(l.id) &&
        s.works.some((w) => w.id === l.work) &&
        Array.isArray(l.files) &&
        typeof l.index === 'string',
    ) ||
    new Set(s.libraries.map((l) => l.id)).size !== s.libraries.length ||
    !Number.isSafeInteger(s.sequence)
  )
    throw Error('Invalid workspace format.');
  for (const w of s.works) inside(root, w.note);
  for (const entry of s.libraries) for (const p of entry.files) inside(root, p.page);
  return { s, hash };
}

export function current(d) {
  recoverBeforeRead(d);
  if (!plainFile(d.registry)) return null;
  const meta = JSON.parse(read(d.registry, 8 * 1024 * 1024));
  checkRoot(d, meta.root);
  if (!/^[0-9a-f]{64}$/.test(meta.hash)) throw Error('Invalid local registration.');
  const { s } = load(meta.root, meta.hash);
  if (s.schema !== 10)
    throw Error('Use the previous installed CLI on this device or preview upgrade to an unused folder.');
  return {
    root: meta.root,
    state: { ...s, connections: meta.connections, sources: meta.sources ?? [] },
    hash: meta.hash,
    stamp: digest(meta),
  };
}

export function restore(root) {
  const { s, hash } = load(root);
  // locate() in both restore callers finds renamed work notes by work_id.
  for (const w of s.works) {
    const file = inside(root, w.note);
    if (stat(file)) read(file);
  }
  for (const m of s.memos ?? []) {
    if (m.imported) continue;
    if (typeof m.page !== 'string' || !m.page.startsWith('Inbox/')) throw Error('Unexpected memo location.');
    read(inside(root, m.page), 512 * 1024);
  }
  for (const l of s.libraries) {
    if (l.indexHash && sha(read(inside(root, l.index))) !== l.indexHash)
      throw Error('Restore requires an intact source index.');
    for (const p of l.files) {
      if (sha(read(inside(root, p.page))) !== p.hash) throw Error('Restore requires intact source pages.');
    }
  }
  // A moved copy has no right to send, consume old exceptions or invoke an old host.
  return {
    hash,
    state: {
      ...s,
      schema: 10,
      documents: s.schema === 10 ? s.documents ?? [] : [],
      caseSuites: s.schema === 10 ? s.caseSuites ?? [] : [],
      caseResults: s.schema === 10 ? s.caseResults ?? [] : [],
      guides: s.schema >= 9 ? s.guides : [],
      live: s.schema >= 9 ? s.live : [],
      memos: s.memos ?? [],
      // Restored legacy notes keep their original layout until explicitly copied.
      layout:
        s.layout ??
        (s.schema < 8 && s.lang === 'ko' && s.works.some((w) => w.note.startsWith('업무/'))
          ? 'legacy-ko'
          : 'english'),
      connections: [],
      exceptions: [],
      routes: {},
      dispatches: s.dispatches.map((item) => ({ question: item.question, status: 'review-delivery' })),
      receipts: [],
      sources: [],
    },
  };
}

export function locked(d, run) {
  return singleWriter(d, run);
}

// External actions keep their existing rollback contract. A capture is
// entirely local and its page joins the ledger and registration transaction.
export function persist(d, root, state, writes, effect, expected, capture = false) {
  const dir = join(root, '.tactpin');
  safeDir(dir);
  const undo = [];
  const save = (path, body, old) => {
    const created = [];
    for (let dir = dirname(path); !stat(dir); dir = dirname(dir)) created.push(dir);
    for (const dir of created.reverse()) {
      mkdirSync(dir, { mode: 0o700 });
      undo.push(() => rmdirSync(dir));
    }
    if (old === null) exclusive(path, body);
    else {
      if (read(path) !== old) throw Error('A local edit occurred. Preview again.');
      replace(path, body);
    }
    undo.push(() => {
      if (read(path) === body) old === null ? rmSync(path) : replace(path, old);
    });
  };
  try {
    // Claim the destination before any links can be activated.
    if (!stat(root)) {
      mkdirSync(root, { mode: 0o700 });
      undo.push(() => rmdirSync(root));
    }
    if (!stat(dir)) {
      mkdirSync(dir, { mode: 0o700 });
      undo.push(() => rmdirSync(dir));
    }
    const ledger = join(root, ledgerName),
      old = plainFile(ledger) ? read(ledger) : null;
    if ((old === null ? null : sha(old)) !== expected) throw Error('Workspace changed during update.');
    let memo;
    if (capture) {
      const w = writes[0],
        item = state.memos.at(-1);
      if (
        effect ||
        writes.length !== 1 ||
        w.old !== null ||
        item?.page !== w.key ||
        item.hash !== sha(w.body) ||
        stat(inside(root, w.key))
      )
        throw Error('Invalid memo write plan.');
      memo = { key: w.key, body: w.body };
    } else {
      for (const w of writes) save(inside(root, w.key), w.body, w.old);
    }
    if (effect) undo.push(effect());
    const { connections, sources, readings, ...portable } = state;
    const raw = JSON.stringify(portable) + '\n';
    if (Buffer.byteLength(raw) > 128 * 1024 * 1024)
      throw Error('Workspace size limit reached. Archive older work before continuing.');
    const registry = JSON.stringify({ root, connections, sources, hash: sha(raw) }) + '\n';
    commitLocal(d, raw, registry, expected, memo, () => {
      undo.length = 0;
    });
  } catch (e) {
    for (const fn of undo.reverse())
      try {
        fn?.();
      } catch {}
    throw e;
  }
}
