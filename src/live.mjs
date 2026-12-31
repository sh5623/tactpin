// Only the owner-selected block is live. Metadata, recipients and allowed
// choices are in the ledger, not inferred from surrounding Markdown.
import { inside, read, sha, digest, stat } from './vault.mjs';
import { validId, checkPreference } from './projects.mjs';
import { validateChecks } from './evaluate.mjs';
import { isRetired } from './retirement.mjs';
import { secretsIn } from './transfer.mjs';

const start = (id) => '<!-- tactpin:' + id + ' -->';
const end = (id) => '<!-- /tactpin:' + id + ' -->';
const marker = /<!--\s*\/?tactpin\s*:/i;
const clean = (v, max = 8192) => {
  if (
    typeof v !== 'string' ||
    !v.trim() ||
    Buffer.byteLength(v) > max ||
    marker.test(v) ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v) ||
    secretsIn(v.split('\n')).length ||
    /(?:^|\s)(?:\/(?:Users|home)\/|[A-Za-z]:\\Users\\)/m.test(v)
  )
    throw Error('Choose a nonempty, portable excerpt without credentials or control markers.');
  return v.replace(/\r\n?/g, '\n').normalize().trim();
};
const titleOf = (value) => {
  const result = clean(value, 180);
  if (/[\r\n<>\[\]]/.test(result)) throw Error('Use a single line for the title.');
  return result;
};
const block = (body, id) => {
  const lines = body.split(/\r?\n/);
  const open = lines.indexOf(start(id)),
    close = lines.indexOf(end(id));
  if (
    open < 0 ||
    close <= open + 1 ||
    lines.lastIndexOf(start(id)) !== open ||
    lines.lastIndexOf(end(id)) !== close
  )
    throw Error('Missing or ambiguous block.');
  const content = lines.slice(open + 1, close).join('\n');
  if (marker.test(content)) throw Error('Nested block.');
  const plain = lines.filter(line=>!marker.test(line)).join('\n');
  const first = lines.slice(0,open).filter(line=>!marker.test(line)).length + 1;
  if (isRetired(plain,first,first+close-open-2)) throw Error('Retired block.');
  return clean(content);
};

function note(root, w) {
  const file = inside(root, w.note);
  const before = stat(file);
  const raw = read(file, 2 * 1024 * 1024);
  const after = stat(file);
  if (
    before.ino !== after.ino ||
    before.mtimeMs !== after.mtimeMs ||
    before.size !== after.size ||
    !/^---\r?\n/.test(raw) ||
    /^work_id: ([^\r\n]+)\r?$/m.exec(raw.split(/\r?\n---\r?\n/, 1)[0])?.[1] !== w.id
  )
    throw Error('Work note changed. Check work_id and retry.');
  return raw;
}
function valueFor(def, raw) {
  const { work, id, title, kind } = def;
  const value = block(raw, id);
  const choice = kind === 'choice' && def.choices.find((x) => x.value === value);
  if (kind === 'choice' && !choice) throw Error('Unknown option.');
  const text = choice ? choice.text : value;
  const hash = digest([work, id, title, kind, value, text, choice?.checks]);
  return { work, id, title, kind, hash, text, ...(choice ? { value, checks: choice.checks } : {}) };
}

// Read-through instead of file watchers. Unrelated private edits do not
// change the effective version. Values are never written into the registry.
export function readLive(root, s, work) {
  const notes = new Map();
  return (s.live ?? [])
    .filter((d) => !work || d.work === work)
    .map((d) => {
      const { work, id, title, kind } = d;
      try {
        if (!notes.has(work))
          notes.set(
            work,
            note(
              root,
              s.works.find((w) => w.id === work),
            ),
          );
        return valueFor(d, notes.get(work));
      } catch {
        return { work, id, title, kind, unavailable: true, hash: null };
      }
    });
}

export function setLive(root, s, input, writes) {
  const { work, id, kind = 'reference' } = input;
  const w = s.works.find((w) => w.id === work);
  if (!w || !validId(id)) throw Error('Select an existing work and a short live ID.');
  const defs = (s.live ??= []);
  const prior = defs.find((x) => x.work === work && x.id === id);
  if (input.revoke === true) {
    if (!prior) throw Error('Unknown live block.');
    s.live = defs.filter((d) => d !== prior);
    return { work, id, revoked: true, note: w.note, retained: true };
  }
  if (prior || !['choice', 'reference'].includes(kind) || defs.filter((d) => d.work === work).length >= 64)
    throw Error('Use a new ID for a reference or choice. Revoke an existing binding before replacing it.');
  const title = titleOf(input.title);
  const def = { work, id, title, kind };
  if (kind === 'choice') {
    if (
      !Array.isArray(input.choices) ||
      input.choices.length < 2 ||
      input.choices.length > 24 ||
      new Set(input.choices.map((c) => c?.value)).size !== input.choices.length
    )
      throw Error('List two to 24 distinct approved choices.');
    def.choices = input.choices.map((c) => {
      if (!validId(c.value)) throw Error('Use short IDs as choice values.');
      const text = clean(c.text, 1500);
      checkPreference(text);
      const checks = c.checks === undefined ? null : validateChecks(c.checks);
      if (checks && secretsIn([JSON.stringify(checks)]).length) throw Error('Review the supplied checks.');
      return { value: c.value, text, checks };
    });
  } else if (input.choices !== undefined) throw Error('Choices require kind choice.');
  const old = note(root, w);
  let body = old;
  if (input.text !== undefined || input.first !== undefined || input.last !== undefined) {
    if (old.includes(start(id)) || old.includes(end(id)))
      throw Error('This marker already exists. Bind its existing contents.');
    const eol = old.includes('\r\n') ? '\r\n' : '\n';
    const wrap = (value) => [start(id), value, end(id)].join(eol);
    if (input.text !== undefined) {
      if (input.first !== undefined || input.last !== undefined) throw Error('Choose lines or new text.');
      const help =
        s.lang === 'ko' ? '저장하면 다음 작업에서 공유됩니다.' : 'Saved edits are shared on the next read.';
      const options = def.choices?.map((c) => c.value).join(' · ');
      body += [
        eol + '### ' + title,
        '> ' + help + ' (' + work + ' / ' + id + ')' + (options ? ' · ' + options : ''),
        '',
        wrap(clean(input.text).replaceAll('\n', eol)),
        '',
      ].join(eol);
    } else {
      const { first, last } = input;
      const lines = old.split(eol);
      const front = lines.indexOf('---', 1);
      if (
        !Number.isInteger(first) ||
        !Number.isInteger(last) ||
        front < 1 ||
        first <= front + 1 ||
        last < first ||
        last > lines.length
      )
        throw Error('Select a range below the note header.');
      const value = lines.slice(first - 1, last).join(eol);
      clean(value);
      lines.splice(first - 1, last - first + 1, wrap(value));
      body = lines.join(eol);
    }
    if (Buffer.byteLength(body) > 2 * 1024 * 1024) throw Error('Work note is too large.');
    for (const existing of defs.filter((row) => row.work === work)) {
      if (valueFor(existing, old).hash !== valueFor(existing, body).hash) throw Error('Avoid overlapping blocks.');
    }
    writes.push({ key: w.note, old, body });
  }
  const selected = valueFor(def, body);
  defs.push(def);
  return {
    ...def,
    note: w.note,
    firstMarker: start(id),
    lastMarker: end(id),
    noteHash: sha(old),
    selected,
    scope: 'Future edits inside this block are read by connections for this work only.',
  };
}

export function formatReadings(rows = []) {
  return rows
    .map(({ id, title, kind, text, unavailable }) =>
      unavailable
        ? '[Unavailable · ' + id + '] ' + title + ' — confirm before relying on this item.'
        : '[' +
          (kind === 'choice' ? 'Approved choice' : 'Evidence only') +
          ' · ' +
          id +
          '] ' +
          title +
          '\n' +
          (kind === 'choice'
            ? text
            : text
                .split('\n')
                .map((line) => '> ' + line)
                .join('\n')),
    )
    .join('\n\n');
}

export function liveSource(s, { work, key }) {
  if (!s.works.some((w) => w.id === work)) throw Error('Unknown work.');
  const pages = s.readings
    .filter((r) => r.work === work && (!key || r.id === key))
    .map((r) => ({
      key: r.id,
      title: r.title,
      hash: r.hash,
      kind: r.kind,
      ...(r.unavailable ? { unavailable: true } : key ? { text: r.text } : {}),
    }));
  if (!pages.length) throw Error('Unknown live reference for this work.');
  return { library: '@live', pages };
}
