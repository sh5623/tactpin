import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { nodeCommand, profilePath } from './adapter.mjs';
import { botStatus } from './bot.mjs';
import { name, version } from './identity.mjs';
import { standalone, validateSpaceBot } from './workspace.mjs';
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

function optionsFor(bound, script, at, days, closePolicy = 'bot') {
  if (!['bot', 'cas'].includes(closePolicy)) throw Error('Use --close-policy bot or cas.');
  const { root, profile, agent, id, brain, entry } = bound;
  const bot = bound.standalone ? bound.spaceBot : entry.onboarding?.[agent];
  if (bound.standalone) validateSpaceBot(bot, id);
  else if (bot?.mode !== 'existing-bot' || bot.project !== root || !bound.binding || botStatus(bot, brain, id, agent)?.state !== 'installed') {
    throw Error('An intact existing-bot connection is required for the interview queue.');
  }
  const digest = inspectScript(bot.directory, script);
  return { version, root, profile, agent, id, brain, binding: bound.binding, closePolicy,
    ...(bound.standalone && { standalone: true }), identity: bound.standalone ? entry.spaceEpoch : entry.identity,
    directory: bot.directory, key: bot.key, script, digest, ...schedule(at, days) };
}

function commands(cfg) {
  const home = dirname(cfg.brain);
  const cli = join(home, '.local', 'share', name, 'releases', version, 'cli.mjs');
  const key = cfg.agent === 'claude' ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME';
  const run = 'HOME=' + quote(home) + ' ' + (cfg.standalone ? '' : key + '=' + quote(dirname(cfg.profile)) + ' ') +
    nodeCommand(cli) + ' interview --agent ' + cfg.agent + (cfg.standalone ? ' --space ' + cfg.id : ' --project ' + quote(cfg.root)) +
    ' --binding ' + quote(cfg.binding) + ' --queue-grant ' + quote(cfg.approval ?? 'PENDING');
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
  if (!Array.isArray(rows) || rows.some(row => !queueId(row?.id))) {
    throw Error('Invalid queue list. Check the queue.');
  }
  return rows;
}

// A stable ref recovers an add that succeeded remotely just before a crash.
// Only touched rows with matching source, namespace, reference and question
// can ever be imported or closed. Other queue entries remain private.
function groupsFor(cfg, state) {
  // Preserve pending questions when standalone work is attached to Git.
  const prefix = 'tactpin:' + fingerprint(cfg.brain, cfg.id, cfg.directory, cfg.key).slice(0, 20) + ':';
  const prior = 'tactpin:' + fingerprint(cfg.brain, cfg.identity, cfg.directory, cfg.key).slice(0, 20) + ':';
  const tasks = new Map(state.tasks.map(t => ['task:' + t.id, t]));
  const groups = new Map();
  const activeKeys = new Map();
  for (const item of state.items.filter(actionable)) {
    const task = tasks.get(item.source);
    const workflow = item.workflow ?? task?.workflow;
    const signature = fingerprint(item.kind, item.topic, item.text, item.checks, task?.checks, task?.additionalChecks, workflow);
    const topic = workflow ? workflow + ' / ' + item.topic : item.topic;
    const previous = [prefix, prior].some(key => item.interview?.ref?.startsWith(key)) ? item.interview : undefined;
    const open = item.status === 'open';
    const ref = previous?.ref ?? (open ? activeKeys.get(signature) : undefined) ?? prefix + item.id;
    if (open && !previous?.archived) activeKeys.set(signature, ref);
    let group = groups.get(ref);
    if (!group) {
      group = { ref, signature, items: [], previous, open: false, blocking: false,
        topic: cfg.id + ' ' + topic + ' [' + fingerprint(ref).slice(0, 16) + ']',
        question: '[' + cfg.id + '] ' + topic + ' — ' + item.text };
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
  return groups.filter(({ previous: p, open, blocking }) => {
    if (!open || p?.conflict || p?.archived) return false;
    if (blocking) return !p?.urgentAt && (!p || ['open', 'asked'].includes(p.status));
    return slot && !p?.notifiedAt && (!p || p.status === 'open');
  });
}

const terminal = status => ['skipped', 'applied'].includes(status);
const disposition = group => group.items.some(item =>
  ['applied', 'once', 'replaced', 'retired'].includes(item.status)) ? 'applied' : 'skipped';

// This is also the contract of close-if-current. A trusted adapter compares the
// expected row *under its own queue write lock*. An ordinary legacy apply/skip
// cannot provide that guarantee, even if we checked the answer a second earlier.
const rowVersion = row => fingerprint(row.id, row.source, row.topic, row.question, row.ref,
  row.status, row.answer ?? null, row.answeredAt ?? null, row.updatedAt ?? null, !!row.blocking);
const norm = value => typeof value === 'string' ? value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase() : '';
function duplicates(rows, group) {
  const { text, topic } = group.items[0];
  return rows.filter(row => row.source === 'owner-correction' && !terminal(row.status) &&
    (norm(row.question) === norm(text) || norm(row.topic) === norm(topic)));
}

function locate(rows, group) {
  const matches = rows.filter(row => row.ref === group.ref || (row.source === 'tactpin' && row.topic === group.topic));
  const row = matches[0];
  if (!row) {
    if (group.previous?.externalId) return { error: 'missing-row' };
    if (group.open && duplicates(rows, group).length) return { error: 'possible-duplicate' };
    return {};
  }
  if (matches.length !== 1 || row.ref !== group.ref || row.source !== 'tactpin' ||
      row.topic !== group.topic || row.question !== group.question || !externalStates.includes(row.status) ||
      (group.previous?.externalId && row.id !== group.previous.externalId) ||
      rows.filter(r => r.id === row.id).length !== 1) return { error: 'ambiguous-row' };
  if (group.open && !terminal(row.status) && duplicates(rows, group).length) return { error: 'possible-duplicate' };
  if (row.answer != null && (typeof row.answer !== 'string' || Buffer.byteLength(row.answer) > 8192 ||
      row.answer.includes('\0'))) return { error: 'invalid-answer' };
  return { row };
}

function recordFor(group, row) {
  const record = { ref: group.ref, externalId: row.id, status: row.status, version: rowVersion(row) };
  for (const key of ['notifiedAt', 'batch', 'urgentAt']) {
    if (group.previous?.[key]) record[key] = group.previous[key];
  }
  if (row.answer != null) record.answer = row.answer;
  return record;
}

function assign(group, record) {
  group.previous = record;
  for (const item of group.items) item.interview = record;
}

function checkedConfig(bound) {
  const current = bound.entry.interview;
  if (!current) throw Error('Approve an interview queue connection first.');
  if (bound.agent !== current.agent || bound.root !== current.root || current.profile !== bound.profile) {
    throw Error('Use the interview connection’s registered checkout and agent.');
  }
  const cfg = optionsFor(bound, current.script, current.at, current.days, current.closePolicy);
  if (current.approval) cfg.approval = current.approval;
  if (fingerprint(cfg) !== fingerprint(current)) throw Error('Interview connection changed. Preview again.');
  return cfg;
}

// Called inside the registry lock, immediately before a linked decision can be
// published. Never execute bot code merely because a note or a ledger names it.
export function checkInterviewResolution(bound, state, item, choice) {
  const current = bound.entry.interview;
  const link = item.interview;
  if (!link || link.archived || ['retire','replace'].includes(choice)) return;
  if (!current && choice === 'reject') return;
  if (!current) throw Error('This proposal needs its original queue. Reject it or reconnect before approval.');
  const cfg = checkedConfig(bound);
  const group = groupsFor(cfg, state).find(g => g.ref === link.ref && g.items.includes(item));
  if (!group || !link.externalId || link.conflict) throw Error('Resolve the interview conflict before approving this item.');
  const { row } = locate(rowsFor(cfg), group);
  if (!row || rowVersion(row) !== link.version) {
    throw Error('Interview answer or status changed. Run interview --sync and review the latest reply.');
  }
  if (row.status === 'skipped' && (choice === 'project' || choice === 'once')) {
    throw Error('This question was skipped by the bot. Reject it and review any new proposal separately.');
  }
}

// Closed records keep a tombstone after the bot archives them. Open or
// ambiguous records are isolated per group, so a damaged reference cannot
// prevent future questions for unrelated items from being delivered.
function sync(cfg, state, groups, now) {
  let rows = rowsFor(cfg);
  const before = fingerprint(state);
  let added = 0, closed = 0, archived = 0;
  const needsReview = new Set(), conflicts = [], pendingClose = [];
  function conflict(group, reason) {
    const ids = group.items.map(item => item.id);
    ids.forEach(id => needsReview.add(id));
    conflicts.push({ items: ids, reason, externalId: group.previous?.externalId ?? null });
    // Keep the original version so a future sync cannot silently accept a
    // changed answer just because it was observed during the previous sync.
    assign(group, { ref: group.ref, ...group.previous, conflict: reason });
  }
  for (const group of groups) {
    const previous = group.previous;
    if (previous?.archived) continue;
    let { row, error } = locate(rows, group);
    if (error) {
      if (error === 'missing-row' && !group.open && !previous?.conflict &&
          previous?.status === disposition(group)) {
        assign(group, { ...previous, archived: true });
        archived++;
      } else conflict(group, error);
      continue;
    }
    if (!row && previous?.conflict) {
      conflict(group, previous.conflict);
      continue;
    }
    if (group.open && (!row || (group.blocking && !row.blocking && ['open', 'asked'].includes(row.status)))) {
      const id = invoke(cfg, ['add', '--source', 'tactpin', '--topic', group.topic, '--question', group.question,
        '--recommended', 'Review this item in Tactpin before saving a recurring preference.', '--ref', group.ref,
        ...(group.blocking ? ['--blocking'] : [])]);
      rows = rowsFor(cfg);
      const created = locate(rows, group).row;
      if (!created || id !== created.id || (group.blocking && !created.blocking)) {
        conflict(group, 'unconfirmed-add');
        continue;
      }
      if (!row) added++;
      row = created;
    }
    if (!row) continue;
    if (group.open) {
      assign(group, recordFor(group, row));
      if (row.status !== 'open' && row.status !== 'asked') {
        for (const item of group.items) if (item.status === 'open') needsReview.add(item.id);
      }
      continue;
    }
    // A locally resolved item cannot confer approval for a later change made
    // on the bot. Check identity, status and the exact original answer again.
    const desired = disposition(group);
    if (!previous?.version || (row.answer ?? null) !== (previous.answer ?? null)) {
      conflict(group, 'answer-changed');
      continue;
    }
    if (terminal(row.status)) {
      if (row.status !== desired) conflict(group, 'divergent-resolution');
      else assign(group, recordFor(group, row));
      continue;
    }
    if (rowVersion(row) !== previous.version) {
      conflict(group, 'status-changed');
      continue;
    }
    if (cfg.closePolicy === 'bot') {
      pendingClose.push({ externalId: row.id, action: desired === 'applied' ? 'apply' : 'skip',
        ref: group.ref, items: group.items.map(item => item.id) });
      assign(group, recordFor(group, row));
      continue;
    }
    let returned;
    try {
      returned = invoke(cfg, ['close-if-current', row.id, '--expected', previous.version,
        '--action', desired === 'applied' ? 'apply' : 'skip', '--ref', group.ref]);
    } catch {
      conflict(group, 'conditional-close-refused');
      continue;
    }
    rows = rowsFor(cfg);
    const result = locate(rows, group).row;
    if (!result || returned !== result.id || result.status !== desired ||
        (result.answer ?? null) !== (previous.answer ?? null)) {
      conflict(group, 'unconfirmed-close');
      continue;
    }
    assign(group, recordFor(group, result));
    closed++;
  }
  const due = digest(cfg, groups, now);
  for (const group of due) {
    group.previous.notifiedAt = now.toISOString();
    if (group.blocking) group.previous.urgentAt = now.toISOString();
    else group.previous.batch = now.toDateString();
  }
  const changed = before !== fingerprint(state);
  const warnings = changed ? saveState(cfg.brain, state) : [];
  const ownerCorrections = groups.filter(g => g.items.some(i => i.source === 'owner-correction' ||
    i.refs?.includes('owner-correction')));
  const unresolved = g => g.previous?.conflict === 'possible-duplicate';
  const botRows = new Map(rows.map(r => [r.id, r]));
  // Teams that count native owner corrections plus blocking rows can include
  // this separate list once, filtered by creation date for the target period.
  const additionalInterventions = ownerCorrections.flatMap(g => {
    const row = botRows.get(g.previous?.externalId);
    if (unresolved(g) || !row || row.ref !== g.ref || row.source !== 'tactpin' || row.blocking) return [];
    return [{ externalId: row.id, createdAt: g.items[0].createdAt }];
  });
  return { project: cfg.id, synced: true, changed, added, closed, archived, pendingClose, conflicts,
    needsReview: [...needsReview], due: due.length > 0, digest: due.map(g => g.previous.externalId), warnings,
    stats: { ownerCorrections: ownerCorrections.length,
      alreadyInBot: ownerCorrections.filter(unresolved).length, additionalInterventions,
      blocking: groups.filter(g => g.open && g.blocking && !g.previous?.archived).length } };
}

function acknowledge(bound, state, cfg, groups, id, apply, confirm, now) {
  const group = groups.find(g => g.items.some(i => i.id === id));
  if (!group?.previous?.conflict || group.previous.archived) throw Error('Run sync and select a current conflict.');
  const rows = rowsFor(cfg);
  const { row, error } = locate(rows, group);
  const candidates = rows.filter(r => r.ref === group.ref || r.id === group.previous.externalId ||
    (r.source === 'tactpin' && r.topic === group.topic));
  const snapshot = { project: bound.id, items: group.items.map(i => ({ id: i.id, status: i.status })),
    reason: group.previous.conflict, lastSeen: group.previous,
    latest: row ? recordFor(group, row) : { reason: error ?? 'unavailable' },
    notice: 'Archive this link locally after reconciling it. The bot and all local rules keep their current state. Open items become local only.' };
  const token = fingerprint(snapshot, id, cfg, group.items, candidates, duplicates(rows, group)).slice(0, 24);
  if (!apply) return { ...snapshot, applied: false, confirm: token };
  if (token !== confirm) throw Error('Conflict changed. Review it again before confirming.');
  const { conflict: reason, ...previous } = group.previous;
  assign(group, { ...(row ? recordFor(group, row) : previous), archived: true,
    acknowledged: reason, acknowledgedAt: now.toISOString() });
  return { ...snapshot, applied: true, warnings: saveState(cfg.brain, state) };
}

export function interview(opts, brain, now = new Date()) {
  const { agent = 'claude', project, home, env, queueScript, at, days, disconnect, due, sync: syncing, apply, confirm } = opts;
  const closePolicy = opts.closePolicy ?? opts['close-policy'];
  const ack = opts.ackConflict ?? opts['ack-conflict'];
  const changing = queueScript !== undefined || disconnect || ack !== undefined;
  if ([!!changing, !!syncing, !!due].filter(Boolean).length > 1 || (disconnect && queueScript !== undefined) ||
      (queueScript === undefined && (at !== undefined || days !== undefined || closePolicy !== undefined)) ||
      (ack !== undefined && (disconnect || queueScript !== undefined || !ack)) ||
      (opts.preview && (syncing || due || apply)) || (apply && !changing) || (confirm !== undefined && !apply)) {
    throw Error('Choose interview configuration, --sync, --due or --disconnect separately.');
  }
  const run = () => {
    const bound = opts.space ? standalone(brain, opts.space, agent, opts.binding) :
      binding(brain, agent, project, profilePath(agent, home, env), opts.binding);
    const current = bound.entry.interview;
    const grant = opts['queue-grant'];
    if (grant !== undefined && (!current?.approval || current.approval !== grant)) {
      throw Error('Queue approval changed. Use the latest scheduled commands.');
    }
    if (current && (current.agent !== agent || current.root !== bound.root || current.profile !== bound.profile)) {
      throw Error('This project already routes interviews through another checkout or agent. Use that connection.');
    }
    if (ack !== undefined) {
      const cfg = checkedConfig(bound);
      const state = loadState(brain, bound.id);
      return acknowledge(bound, state, cfg, groupsFor(cfg, state), ack, apply, confirm, now);
    }
    if (changing) {
      if (disconnect && !current) throw Error('No interview connection to remove.');
      const next = disconnect ? undefined : optionsFor(bound, queueScript, at, days, closePolicy);
      const questions = next ? groupsFor(next, loadState(brain, bound.id)).filter(g => g.open && !g.previous?.archived)
        .map(({ topic, question, ref, blocking }) => ({ topic, question, ref, blocking })) : [];
      const plan = { project: bound.id, previous: current ?? null, connection: next ?? null, questions,
        commands: next ? commands(next) : null, configured: !!next,
        notice: !next ? 'Revoke sync and stop the scheduled task.' :
          'Sync and linked resolution checks run trusted local Node code as you. Export present and future questions. Read replies for review. ' +
          (next.closePolicy === 'bot' ? 'The bot closes its own rows.' : 'Conditional queue updates require a close-if-current adapter.') +
          ' No scheduling, messaging or rule approval is performed.' };
      const token = fingerprint(plan, bound.entry.identity).slice(0, 24);
      if (!apply) return { ...plan, applied: false, confirm: token };
      if (confirm !== token) throw Error('Preview this exact queue script and schedule. Pass --apply --confirm TOKEN.');
      const db = registry(brain);
      const entry = (opts.space ? db.spaces : db.projects).find(p => p.id === bound.id);
      if (fingerprint(entry) !== fingerprint(bound.entry)) throw Error('Connection changed. Preview again.');
      if (next) entry.interview = { ...next, approval: randomUUID() };
      else delete entry.interview;
      writePrivate(join(brain, 'projects.json'), JSON.stringify(db, null, 2) + '\n');
      return { ...plan, applied: true, commands: entry.interview ? commands(entry.interview) : null };
    }
    if (!syncing && !due) {
      return { project: bound.id, configured: !!current, connection: current ?? null,
        commands: current ? commands(current) : null };
    }
    const cfg = checkedConfig(bound);
    if (opts.watchApproval !== undefined && cfg.approval !== opts.watchApproval) {
      throw Error('Interview approval changed. Start a new watcher with the current command.');
    }
    const state = loadState(brain, bound.id);
    const groups = groupsFor(cfg, state);
    if (syncing) return sync(cfg, state, groups, now);
    const pending = digest(cfg, groups, now);
    if (!pending.length) process.exitCode = 1;
    return { project: cfg.id, due: !!pending.length, count: pending.length };
  };
  return apply || syncing ? mutate(brain, run) : run();
}
