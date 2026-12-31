// Opt-in local queue protocol. Delivery and closing belong to the existing bot.
// Never execute an imported tool, a reply, or a command supplied by a worker.
import { execFileSync } from 'node:child_process';
import { resolve, sep } from 'node:path';
import { digest, read, stat } from './vault.mjs';

function inspect(c, script) {
  if (
    !c ||
    c.mode !== 'existing-bot' ||
    typeof script !== 'string' ||
    resolve(script) !== script ||
    !script.startsWith(c.path + sep) ||
    !script.endsWith('.mjs')
  ) {
    throw Error('Choose the trusted queue module inside the existing bot.');
  }
  const raw = read(script, 512 * 1024);
  for (let path = script; path !== c.path; path = resolve(path, '..')) {
    const f = stat(path);
    if (!f || f.uid !== process.getuid() || f.mode & 0o022) throw Error('Unsafe queue path.');
  }
  return digest([c.generation, script, raw]);
}

// The bot may already hold this question from before Tactpin. Width, case and spacing never
// make a second question. A row without a Tactpin reference stays the bot's own.
const HELD = 'review-needed';
const plain = (value) =>
  typeof value === 'string' ? value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase() : '';
const native = (row) => typeof row.ref !== 'string' || !row.ref.startsWith('tactpin:');

export function configureQueue(state, c, input) {
  const work = input.work;
  for (const row of state.connections) if (row.queues) delete row.queues[work];
  if (input.script === undefined) return null;
  const hash = inspect(c, input.script);
  const grant = digest([hash, work, state.sequence]);
  c.queues ??= {};
  c.queues[work] = { script: input.script, hash, grant };
  return {
    ...c.queues[work],
    scope: 'Review and future questions for this work only. The trusted local program runs with your account.',
  };
}

export function syncQueue(home, state, input) {
  const { by, work, grant } = input;
  const c = state.connections.find((row) => row.id === by);
  const cfg = c?.queues?.[work];
  if (!cfg || cfg.grant !== grant || state.routes[work] !== by) throw Error('Missing or revoked queue approval.');
  const invoke = (...args) => {
    if (inspect(c, cfg.script) !== cfg.hash) throw Error('Queue changed. Review the script before reconnecting.');
    try {
      return execFileSync(process.execPath, [cfg.script, ...args], {
        cwd: c.path,
        encoding: 'utf8',
        timeout: 10000,
        maxBuffer: 8 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { HOME: home, PATH: process.env.PATH },
      }).trim();
    } catch {
      throw Error('Queue result unknown. Inspect delivery before retrying.');
    }
  };
  function list() {
    const raw = invoke('list', '--status', 'all', '--json');
    try {
      const rows = JSON.parse(raw);
      if (Array.isArray(rows) && rows.every((r) => typeof r?.id === 'string' && r.id.length <= 160)) return rows;
    } catch {}
    throw Error('Invalid queue response.');
  }
  const q = state.questions.find((q) => q.id === input.question && q.work === work);
  if (!q) throw Error('Select one of this work’s questions.');
  const prior = state.dispatches.find((d) => d.question === q.id);
  const ref = 'tactpin:' + digest([state.id, work, q.id]).slice(0, 32);
  const topic = 'tactpin-' + q.id;
  const wording =
    prior?.wording ??
    [
      q.topic,
      ...q.proposals.map((p, n) => n + 1 + '. ' + p.text),
      q.reason === 'repeat-failure' ? 'Repeated check failure. Review the evidence.' : '',
    ]
      .filter(Boolean)
      .join('\n');
  if (prior && (prior.by !== by || prior.generation !== c.generation || prior.ref !== ref))
    throw Error('Check the previous sender and receipt.');
  if (Buffer.byteLength(wording) > 8192) throw Error('Review this long question directly.');
  const locate = (rows) => {
    const matches = rows.filter((r) => r.ref === ref || r.topic === topic);
    const r = matches[0];
    if (
      matches.length > 1 ||
      (r && (r.ref !== ref || r.source !== 'tactpin' || r.topic !== topic || r.question !== wording)) ||
      (prior && r?.id !== prior.externalId)
    )
      throw Error('Ambiguous delivery. Verify the existing queue entry.');
    return r;
  };
  const rows = list();
  let row = locate(rows),
    added = false;
  if (!row) {
    if (q.status !== 'open') throw Error('Do not deliver a closed question.');
    if (prior && prior.status !== HELD) throw Error('Ambiguous delivery. Verify the existing queue entry.');
    // Never add a copy of the bot's own question, adopt its row or import its answer.
    // The hold lasts until the owner inspects the bot and releases the question.
    // Native forms may store just the bare question. Tactpin adds a topic and
    // numbered alternatives when rendering that same question for delivery.
    const full = plain(wording), title = plain(q.topic);
    const candidate = q.proposals.length === 1 ? plain(q.proposals[0].text) : '';
    const twins = rows.filter((r) => {
      const question = plain(r.question);
      if (!native(r) || !question) return false;
      if (question === full) return true;
      // A title or a short answer alone is ambiguous. Match a standalone
      // question or the complete proposal stored under the very same topic.
      if (question === title && question.endsWith('?')) return true;
      return question === candidate && (question.endsWith('?') || plain(r.topic) === title);
    }).map((r) => r.id);
    const existing = [...new Set(twins)].slice(0, 8);
    if (prior || existing.length) {
      const hold = prior ?? { question: q.id, by, generation: c.generation, ref, status: HELD, existing };
      if (!prior) state.dispatches.push(hold);
      else if (existing.length) hold.existing = existing;
      return {
        question: q.id,
        externalId: null,
        added: false,
        needsReview: true,
        pendingClose: false,
        approved: false,
        status: HELD,
        existing: hold.existing,
      };
    }
    const id = invoke(
      'add',
      '--source',
      'tactpin',
      '--topic',
      topic,
      '--question',
      wording,
      '--recommended',
      state.lang === 'ko' ? 'Tactpin에서 이 판단을 검토해 주세요.' : 'Review this decision in Tactpin.',
      '--ref',
      ref,
    );
    row = locate(list());
    if (!row || row.id !== id) throw Error('Unconfirmed delivery. Check the queue.');
    added = true;
  }
  const record = prior ?? {
    question: q.id,
    by,
    generation: c.generation,
    ref,
    wording,
    externalId: row.id,
    status: 'queued',
    options: digest(q.proposals),
  };
  if (!prior) state.dispatches.push(record);
  if (typeof row.answer === 'string' && row.answer.length <= 8192) record.reply = row.answer;
  else delete record.reply;
  return {
    question: q.id,
    externalId: row.id,
    added,
    needsReview: !!record.reply || record.options !== digest(q.proposals),
    pendingClose: q.status === 'closed',
    approved: false,
    status: record.status,
  };
}
