import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync,
  readdirSync, realpathSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';

const limit = 128;
const events = new Set(['SessionStart', 'startup', 'resume', 'clear', 'compact', 'fork']);
const digest = fields => createHash('sha256').update(JSON.stringify(fields)).digest('hex');
const revisionOK = value => typeof value === 'string' && /^[a-f0-9]{16}$/.test(value);
const stat = path => lstatSync(path, { throwIfNoEntry: false });

// A content marker for freshness comparisons, never an authorization token.
export function stamp(id, text, agent, profile, epoch) {
  return digest([id, text, agent, profile, epoch]).slice(0, 16);
}

function sessionKey({ id, agent, profile, sessionId, epoch }) {
  if (![id, agent, profile, sessionId].every(value =>
    typeof value === 'string' && value.trim() && !/[\x00-\x1f]/.test(value))) return null;
  if (sessionId.length > 512) return null;
  return digest([id, agent, profile, sessionId, epoch]);
}

function directory(brain, create) {
  if (!isAbsolute(brain) || realpathSync(brain) !== resolve(brain)) throw Error('Unsafe brain path.');
  const root = stat(brain);
  if (!root?.isDirectory() || root.uid !== process.getuid() || (root.mode & 0o022)) throw Error('Unsafe brain directory.');
  const dir = join(brain, 'receipts');
  if (create) mkdirSync(dir, { recursive: true, mode: 0o700 });
  const info = stat(dir);
  if (info && (!info.isDirectory() || (info.mode & 0o077) || info.uid !== process.getuid())) {
    throw Error('Unsafe receipt directory.');
  }
  return dir;
}

function safeFile(info) {
  return info?.isFile() && info.nlink === 1 && info.uid === process.getuid() &&
    (info.mode & 0o077) === 0 && info.size <= 512;
}

function receipt(dir, key) {
  const file = join(dir, key + '.json');
  const info = stat(file);
  if (!info) return null;
  if (!safeFile(info)) throw Error('Unsafe receipt.');
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!safeFile(fstatSync(fd))) throw Error('Unsafe receipt.');
    const data = JSON.parse(readFileSync(fd, 'utf8'));
    if (data?.version !== 1 || Object.keys(data).length !== 5 ||
        data.key !== key || !revisionOK(data.revision) ||
        !events.has(data.event) || !Number.isSafeInteger(data.time) ||
        data.time <= 0 || data.time > Date.now()) throw Error('Invalid receipt.');
    return data;
  } finally { closeSync(fd); }
}

// Keep older windows diagnosable without storing a full session history.
function prune(dir, current) {
  const names = readdirSync(dir).filter(name => /^[a-f0-9]{64}\.json$/.test(name) && name !== current);
  if (names.length < limit) return;
  const files = names.map(name => ({ name, info: stat(join(dir, name)) }))
    .filter(({ info }) => safeFile(info)).sort((a, b) => b.info.mtimeMs - a.info.mtimeMs);
  for (const { name, info } of files.slice(limit - 1)) {
    try {
      const file = join(dir, name);
      if (receipt(dir, name.slice(0, -5)) && stat(file)?.ino === info.ino) unlinkSync(file);
    } catch { /* Preserve foreign, invalid or concurrently replaced files. */ }
  }
}

// Probes without a real session identifier must not create diagnostic evidence.
export function recordDelivery(brain, options) {
  const { revision, event = 'SessionStart' } = options;
  const key = sessionKey(options);
  if (!key || !events.has(event) || !revisionOK(revision)) return false;
  try {
    const dir = directory(brain, true);
    receipt(dir, key); // Refuse to replace unsafe or incompatible records.
    const name = key + '.json';
    const tmp = join(dir, '.' + randomUUID() + '.tmp');
    const value = JSON.stringify({ version: 1, key, revision, event, time: Date.now() });
    writeFileSync(tmp, value, { mode: 0o600, flag: 'wx' });
    try { renameSync(tmp, join(dir, name)); }
    catch (error) { unlinkSync(tmp); throw error; }
    prune(dir, name);
    return true;
  } catch { return false; } // Diagnostics must never block the session.
}

export function deliveryStatus(brain, options) {
  const { revision, observed } = options;
  const unknown = { state: 'unknown', evidence: 'none' };
  if (!revisionOK(revision)) return unknown;
  const key = sessionKey(options);
  if (options.sessionId != null && !key) return unknown;
  let saved;
  try { saved = key && receipt(directory(brain, false), key); }
  catch { return unknown; }
  const reported = observed != null;
  if (!saved && !reported) return unknown;
  const mismatch = (saved && saved.revision !== revision) || (reported && revision !== observed);
  return {
    state: mismatch ? 'stale' : reported ? 'current' : 'delivered',
    evidence: saved ? (reported ? 'both' : 'hook') : 'observed',
    ...(saved && { event: saved.event, deliveredAt: new Date(saved.time).toISOString() }),
  };
}
