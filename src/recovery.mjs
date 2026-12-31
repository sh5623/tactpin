// One local writer, with a private commit record. Never infer that an old
// writer is dead from a wall clock. Only reap a recognized owner after ESRCH.
import { randomUUID } from 'node:crypto';
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  linkSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { plainFile } from './projects.mjs';
import { checkRoot, exclusive, inside, ledgerName, make, read, release, sha, stat } from './vault.mjs';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const digest = /^[a-f0-9]{64}$/;
const journal = (d) => join(d.device, 'pending-commit');
const busy = () =>
  Object.assign(Error('Another update is in progress. Retry after it finishes.'), {
    code: 'TACTPIN_BUSY',
    retryable: true,
    retryAfterMs: 250,
  });
const conflict = () =>
  Error('Interrupted local commit conflicts with an edit. Preserve the folder and inspect recovery.');
const privateFile = (info) => info.isFile() && info.uid === process.getuid() && !(info.mode & 0o077);

function owner(file) {
  let fd;
  try {
    const info = stat(file);
    if (!info) return null;
    if (info.isDirectory()) throw busy(); // Never reclaim an unmarked legacy lock.
    if (!privateFile(info) || info.size > 128) throw conflict();
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const opened = fstatSync(fd);
    if (info.dev !== opened.dev || info.ino !== opened.ino || !opened.nlink) return null;
    const [signature, pid, id, rest] = readFileSync(fd, 'utf8').split(':');
    if (
      signature !== 'tactpin-writer-1' ||
      rest !== undefined ||
      !uuid.test(id) ||
      !/^[1-9][0-9]{0,9}$/.test(pid) ||
      Number(pid) > 2147483647
    )
      throw conflict();
    return { pid: Number(pid), id };
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function running(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH'; // Includes a reused PID or inaccessible process.
  }
}

// A complete token appears atomically. Each dead token has its own guard:
// competing reapers serialize, re-check ownership, and cannot unlink a new
// writer. A killed reaper leaves another ordinary, recoverable token.
function claim(d, file, mine, temp, depth = 0) {
  if (depth > 32) throw conflict();
  for (let attempt = 0; attempt < 16; attempt++) {
    try {
      linkSync(temp, file);
      return () => {
        if (owner(file)?.id === mine) unlinkSync(file);
      };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
    const old = owner(file);
    if (!old) continue;
    if (running(old.pid)) throw busy();
    const release = claim(d, join(d.device, 'reap-' + old.id), mine, temp, depth + 1);
    try {
      if (owner(file)?.id === old.id) {
        // Also drop a staging link left by death immediately after link().
        const staged = join(d.device, '.writer-' + old.id);
        if (owner(staged)?.id === old.id) unlinkSync(staged);
        unlinkSync(file);
      }
    } finally {
      release();
    }
  }
  throw busy();
}

export function singleWriter(d, run) {
  make(d.device);
  const id = randomUUID(),
    temp = join(d.device, '.writer-' + id);
  let release;
  exclusive(temp, 'tactpin-writer-1:' + process.pid + ':' + id);
  try {
    release = claim(d, join(d.device, 'lock'), id, temp);
  } finally {
    unlinkSync(temp);
  }
  try {
    // Anything left in preparation never reached the commit point.
    clearTemp(join(d.device, '.pending-commit.tmp'));
    finish(d);
    return run();
  } finally {
    release();
  }
}

// Read-only callers also finish a dead writer's published local commit. A
// healthy concurrent writer gets a brief chance to finish without interruption.
export function recoverBeforeRead(d) {
  if (!stat(journal(d))) {
    // A pre-commit death or post-commit death may leave only a lock.
    // A legacy or active writer need not interrupt ordinary reads.
    try {
      const held = owner(join(d.device, 'lock'));
      if (!held || running(held.pid)) return;
    } catch {
      return;
    }
  }
  for (let n = 0; n === 0 || stat(journal(d)); n++) {
    try {
      return singleWriter(d, () => {});
    } catch (err) {
      if (n >= 10 || err.code !== 'TACTPIN_BUSY') throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
}

function writePrivate(path, body) {
  const fd = openSync(path, 'wx', 0o600);
  try {
    writeFileSync(fd, body);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function clearTemp(path) {
  const info = stat(path);
  if (!info) return;
  if (!privateFile(info) || info.nlink !== 1) throw conflict();
  unlinkSync(path);
}

const hashFile = (path) => (plainFile(path) ? sha(read(path)) : null);

// File names are derived locally, never accepted from the journal. A killed
// writer can leave only a private temporary file or a complete published one.
function publish(path, before, after, body, id) {
  const temp = join(dirname(path), '.write-' + id + '.tmp');
  clearTemp(temp);
  const seen = hashFile(path);
  if (seen === after) return;
  if (seen !== before) throw conflict();
  writePrivate(temp, body);
  if (hashFile(path) !== before) throw conflict();
  renameSync(temp, path);
}

function finish(d) {
  const path = journal(d);
  const info = stat(path);
  if (!info) return;
  if (!privateFile(info)) throw conflict();
  const raw = read(path, 152 * 1024 * 1024);
  const split = raw.indexOf('\n');
  if (split < 1 || split > 24 * 1024 * 1024) throw conflict();
  const ledger = raw.slice(split + 1);
  let header;
  try {
    header = JSON.parse(raw.slice(0, split));
  } catch {
    throw conflict();
  }
  // The ledger already has a digest in the registration. Cover the header
  // separately, so a damaged target, previous digest or memo also fails closed.
  const { integrity, ...plan } = header ?? {};
  if (integrity !== sha(JSON.stringify(plan)) || plan.version !== release) throw conflict();
  const { id, format, registry, initial, previous, memo } = plan;
  if (
    format !== 1 ||
    !uuid.test(id) ||
    typeof registry !== 'string' ||
    (initial !== null && !digest.test(initial)) ||
    (previous !== null && !digest.test(previous))
  )
    throw conflict();
  let meta;
  try {
    meta = JSON.parse(registry);
  } catch {
    throw conflict();
  }
  const { root, hash } = meta ?? {};
  if (typeof root !== 'string' || !Array.isArray(meta.connections)) throw conflict();
  checkRoot(d, root);
  const destination = inside(root, ledgerName);
  const current = hashFile(d.registry),
    next = sha(registry);
  if (sha(ledger) !== hash || (current !== initial && current !== next)) throw conflict();
  const existing = hashFile(destination);
  if (existing !== previous && existing !== hash) throw conflict();
  if (memo) {
    let record;
    try {
      record = JSON.parse(ledger).memos.at(-1);
    } catch {
      throw conflict();
    }
    if (
      typeof memo.body !== 'string' ||
      !uuid.test(record?.id) ||
      !/^[a-z0-9][a-z0-9-]{0,47}$/.test(record.work) ||
      !/^\d{4}-\d{2}-\d{2}T/.test(record.createdAt) ||
      record.page !== 'Inbox/' + record.work + '/' + record.createdAt.slice(0, 10) + '-' + record.id + '.md' ||
      record.page !== memo.key ||
      record.hash !== sha(memo.body) ||
      !previous ||
      !initial
    )
      throw conflict();
    const target = inside(root, record.page);
    make(dirname(target));
    // If the ledger was published, the memo necessarily existed. Respect a
    // subsequent owner deletion instead of silently recreating the page.
    publish(target, existing === hash ? record.hash : null, record.hash, memo.body, id);
  }
  publish(destination, previous, hash, ledger, id);
  publish(d.registry, initial, next, registry, id);
  unlinkSync(path);
}

// A complete write-ahead record is the commit point. Before it is published,
// the caller may roll back. Afterwards recovery replays only local bytes, never
// a hook, a queue invocation, a connector action or an owner decision.
export function commitLocal(d, ledger, registry, previous, memo, committed) {
  if (Buffer.byteLength(registry) > 8 * 1024 * 1024) throw Error('Device registration exceeds the size limit.');
  const path = journal(d),
    temp = join(d.device, '.pending-commit.tmp');
  if (stat(path)) throw conflict();
  clearTemp(temp);
  const initial = hashFile(d.registry);
  const header = { format: 1, version: release, id: randomUUID(), initial, previous, registry, memo };
  header.integrity = sha(JSON.stringify(header));
  try {
    writePrivate(temp, JSON.stringify(header) + '\n' + ledger);
    renameSync(temp, path);
    committed();
  } finally {
    clearTemp(temp);
  }
  finish(d);
}
