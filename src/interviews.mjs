import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { profilePath } from './adapter.mjs';
import { botStatus } from './bot.mjs';
import { name, version } from './identity.mjs';
import { binding, plainFile, registry } from './projects.mjs';
import { fingerprint, loadState, mutate, saveState, writePrivate } from './records.mjs';

const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
const actionable = item => item.kind === 'gap' || item.kind === 'decision';
const queueId = id => typeof id === 'string' && /^[a-zA-Z0-9][\w.-]{0,127}$/.test(id);
const externalStates = ['open', 'asked', 'answered', 'applied', 'skipped'];

// The approved script is local code with the owner's permissions. No project
// file, hook, generated note, bot suggestion or answer can select its path.
function inspectScript(directory, script) {
  if (script !== join(directory, 'scripts/interview/queue.mjs')) {
    throw Error('Select the registered bot’s scripts/interview/queue.mjs by absolute path.');
  }
  for (const dir of [directory, join(directory, 'scripts'), dirname(script)]) {
    const info = lstatSync(dir);
    if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o022) || realpathSync(dir) !== dir ||
        lstatSync(join(dir, '.git'), { throwIfNoEntry: false })) {
      throw Error('Use owned bot directories without links or shared write access.');
    }
  }
  const info = lstatSync(script);
  if (!plainFile(script) || info.uid !== process.getuid() || (info.mode & 0o022) || info.size > 1048576) {
    throw Error('Review the queue script and its permissions.');
  }
  return fingerprint(readFileSync(script));
}

function schedule(at = '15:00', days = '1,2,3,4,5') {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(at) || !/^[1-7](,[1-7]){0,6}$/.test(days)) {
    throw Error('Use --at HH:MM and --days 1,2,3,4,5 with Monday as 1.');
  }
  return { at, days: [...new Set(days.split(','))].sort().join(',') };
}

function optionsFor(bound, script, at, days) {
  const { root, profile, agent, id, brain, entry } = bound;
  const bot = entry.onboarding?.[agent];
  if (bot?.mode !== 'existing-bot' || botStatus(bot, brain, id, agent)?.state !== 'installed') {
    throw Error('An intact existing-bot connection is required for the interview queue.');
  }
  const digest = inspectScript(bot.directory, script);
  return { version, root, profile, agent, id, brain, identity: entry.identity,
    directory: bot.directory, key: bot.key, script, digest, ...schedule(at, days) };
}

function commands(cfg) {
  const home = dirname(cfg.brain);
  const cli = join(home, '.local', 'share', name, 'releases', version, 'cli.mjs');
  const key = cfg.agent === 'claude' ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME';
  const run = 'HOME=' + quote(home) + ' ' + key + '=' + quote(dirname(cfg.profile)) + ' ' +
    quote(process.execPath) + ' ' + quote(cli) + ' interview --agent ' + cfg.agent + ' --project ' + quote(cfg.root);
  return { sync: run + ' --sync', precheck: run + ' --due', watch: run + ' --watch' };
}

function invoke(cfg, args) {
  if (inspectScript(cfg.directory, cfg.script) !== cfg.digest) throw Error('Queue script changed. Preview again.');
  try {
    return execFileSync(process.execPath, [cfg.script, ...args], {
      cwd: cfg.directory, encoding: 'utf8', timeout: 10000, maxBuffer: 8 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'], env: { HOME: dirname(cfg.brain), PATH: process.env.PATH },
    }).trim();
  } catch {
    throw Error('Interview queue command failed. Check the queue and retry sync.');
  }
}

function rowsFor(cfg) {
  let rows;
  const output = invoke(cfg, ['list', '--status', 'all', '--json']);
  try { rows = JSON.parse(output); } catch { /* avoid leaking queue contents */ }
  if (!Array.isArray(rows) || rows.some(row => !queueId(row?.id)) || new Set(rows.map(row => row.id)).size !== rows.length) {
    throw Error('Invalid queue list or duplicate interview IDs. Check the queue.');
  }
  return rows;
}

// A stable ref recovers an add that succeeded remotely just before a crash.
// Only touched rows with matching source, namespace, reference and question
// can ever be imported or closed. Other queue entries remain private.
function groupsFor(cfg, state) {
  const prefix = 'tactpin:' + fingerprint(cfg.brain, cfg.identity, cfg.directory, cfg.key).slice(0, 20) + ':';
  const tasks = new Map(state.tasks.map(t => ['task:' + t.id, t]));
  const groups = new Map();
  const activeKeys = new Map();
  for (const item of state.items.filter(actionable)) {
    const task = tasks.get(item.source);
    const signature = fingerprint(item.kind, item.topic, item.text, item.checks, task?.checks, task?.additionalChecks);
    const previous = item.interview?.ref?.startsWith(prefix) ? item.interview : undefined;
    const open = item.status === 'open';
    const ref = previous?.ref ?? (open ? activeKeys.get(signature) : undefined) ?? prefix + item.id;
    if (open) activeKeys.set(signature, ref);
    let group = groups.get(ref);
    if (!group) {
      group = { ref, signature, items: [], previous, open: false, blocking: false,
        topic: cfg.id + ' ' + item.topic + ' [' + fingerprint(ref).slice(0, 16) + ']',
        question: '[' + cfg.id + '] ' + item.topic + ' — ' + item.text };
      groups.set(ref, group);
    }
    if (group.signature !== signature) throw Error('Conflicting interview references. Inspect the project queue.');
    group.items.push(item);
    group.open ||= open;
    group.blocking ||= open && !!item.blocking;
  }
  return [...groups.values()];
}

function digest(cfg, groups, now) {
  const hhmm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  const slot = cfg.days.split(',').includes(String(now.getDay() || 7)) && hhmm >= cfg.at &&
    !groups.some(g => g.previous?.batch === now.toDateString());
  return groups.filter(g => g.open && !g.previous?.notifiedAt &&
    (!g.previous || g.previous.status === 'open') && (slot || g.blocking));
}

function lookup(rows, group) {
  const matches = rows.filter(row => row.ref === group.ref || (row.source === 'tactpin' && row.topic === group.topic));
  if (!matches.length && !group.previous) return;
  const row = matches[0];
  if (matches.length !== 1 || row.ref !== group.ref || row.source !== 'tactpin' || row.topic !== group.topic ||
      row.question !== group.question || !externalStates.includes(row.status) ||
      (group.previous && row.id !== group.previous.externalId)) {
    throw Error('Interview queue entry is missing, changed or ambiguous. No automatic replacement.');
  }
  return row;
}

function sync(cfg, state, groups, now) {
  let rows = rowsFor(cfg);
  const before = fingerprint(state);
  let added = 0, closed = 0;
  const needsReview = [];
  // Validate all known references before sending any new question.
  for (const group of groups) lookup(rows, group);
  for (const group of groups) {
    let row = lookup(rows, group);
    if (group.open && (!row || (group.blocking && !row.blocking && ['open', 'asked'].includes(row.status)))) {
      const id = invoke(cfg, ['add', '--source', 'tactpin', '--topic', group.topic, '--question', group.question,
        '--recommended', 'Review this item in Tactpin before saving a recurring preference.', '--ref', group.ref,
        ...(group.blocking ? ['--blocking'] : [])]);
      rows = rowsFor(cfg);
      const created = lookup(rows, group);
      if (!created || id !== created.id || (group.blocking && !created.blocking)) throw Error('Queue add could not be confirmed.');
      if (!row) added++;
      row = created;
    }
    if (!row) continue;
    if (!group.open && !['skipped', 'applied'].includes(row.status)) {
      const accepted = group.items.some(item => ['applied', 'once'].includes(item.status));
      const close = accepted ? ['apply', row.id, '--to', group.ref] : ['skip', row.id, '--reason', 'Resolved in Tactpin'];
      invoke(cfg, close);
      rows = rowsFor(cfg);
      row = lookup(rows, group);
      if (row?.status !== (accepted ? 'applied' : 'skipped')) throw Error('Queue resolution could not be confirmed.');
      closed++;
    }
    const record = { ref: group.ref, externalId: row.id, status: row.status };
    if (group.previous?.notifiedAt) record.notifiedAt = group.previous.notifiedAt;
    if (group.previous?.batch) record.batch = group.previous.batch;
    if (row.answer != null && ['answered', 'applied'].includes(row.status)) {
      if (typeof row.answer !== 'string' || Buffer.byteLength(row.answer) > 8192 || row.answer.includes('\0')) {
        throw Error('Invalid queue answer. Review the original question in the bot.');
      }
      record.answer = row.answer;
    }
    group.previous = record;
    for (const item of group.items) {
      item.interview = record;
      if (item.status === 'open' && ['answered', 'skipped', 'applied'].includes(row.status)) needsReview.push(item.id);
    }
  }
  const due = digest(cfg, groups, now);
  for (const group of due) {
    group.previous.notifiedAt = now.toISOString();
    if (!group.blocking) group.previous.batch = now.toDateString();
  }
  const changed = before !== fingerprint(state);
  const warnings = changed ? saveState(cfg.brain, state) : [];
  return { project: cfg.id, synced: true, changed, added, closed, needsReview,
    due: due.length > 0, digest: due.map(g => g.previous.externalId), warnings };
}

export function interview(opts, brain, now = new Date()) {
  const { agent, project, home, env, queueScript, at, days, disconnect, due, sync: syncing, apply, confirm } = opts;
  const changing = queueScript !== undefined || disconnect;
  if ([!!changing, !!syncing, !!due].filter(Boolean).length > 1 || (disconnect && queueScript !== undefined) ||
      (queueScript === undefined && (at !== undefined || days !== undefined)) ||
      (opts.preview && (syncing || due || apply)) || (apply && !changing) || (confirm !== undefined && !apply)) {
    throw Error('Choose interview configuration, --sync, --due or --disconnect separately.');
  }
  const run = () => {
    const bound = binding(brain, agent, project, profilePath(agent, home, env));
    const current = bound.entry.interview;
    if (current && (current.agent !== agent || current.root !== bound.root || current.profile !== bound.profile)) {
      throw Error('This project already routes interviews through another checkout or agent. Use that connection.');
    }
    if (changing) {
      if (disconnect && !current) throw Error('No interview connection to remove.');
      const next = disconnect ? undefined : optionsFor(bound, queueScript, at, days);
      const questions = next ? groupsFor(next, loadState(brain, bound.id)).filter(g => g.open)
        .map(({ topic, question, ref, blocking }) => ({ topic, question, ref, blocking })) : [];
      const plan = { project: bound.id, previous: current ?? null, connection: next ?? null, questions,
        commands: next ? commands(next) : null, configured: !!next,
        notice: 'Sync runs trusted local Node code as you. Export current and future decision and gap questions, read replies for review and close resolved entries. No scheduling, messaging or rule approval is performed.' };
      const token = fingerprint(plan, bound.entry.identity).slice(0, 24);
      if (!apply) return { ...plan, applied: false, confirm: token };
      if (confirm !== token) throw Error('Preview this exact queue script and schedule. Pass --apply --confirm TOKEN.');
      const db = registry(brain);
      const entry = db.projects.find(p => p.id === bound.id);
      if (fingerprint(entry) !== fingerprint(bound.entry)) throw Error('Connection changed. Preview again.');
      if (next) entry.interview = next;
      else delete entry.interview;
      writePrivate(join(brain, 'projects.json'), JSON.stringify(db, null, 2) + '\n');
      return { ...plan, applied: true };
    }
    if (!syncing && !due) {
      return { project: bound.id, configured: !!current, connection: current ?? null,
        commands: current ? commands(current) : null };
    }
    if (!current) throw Error('Approve an interview queue connection first.');
    const cfg = optionsFor(bound, current.script, current.at, current.days);
    if (fingerprint(cfg) !== fingerprint(current)) throw Error('Interview connection changed. Preview again.');
    const state = loadState(brain, bound.id);
    const groups = groupsFor(cfg, state);
    if (syncing) return sync(cfg, state, groups, now);
    const pending = digest(cfg, groups, now);
    if (!pending.length) process.exitCode = 1;
    return { project: cfg.id, due: !!pending.length, count: pending.length };
  };
  return apply || syncing ? mutate(brain, run) : run();
}
