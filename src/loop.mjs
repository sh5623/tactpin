// Pure ledger operations. The caller authenticates the actor, checks the role,
// obtains any owner confirmation, then commits the changed state under its lock.
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { evaluate, validateChecks } from './evaluate.mjs';
import { guideFor, composeBriefText } from './brief.mjs';
import { formatReadings } from './live.mjs';
import { checkPreference } from './projects.mjs';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const now = () => new Date().toISOString();
const applicable = (r, work) => r.works.includes(work);
const live = (r, at) => r.active && (r.expiry == null || Date.parse(r.expiry) > Date.parse(at));
const open = (state, work) => state.questions.filter(q => q.work === work && q.status === 'open');
const scoped = (rows, work, id) => rows.find(row => row.id === id && row.work === work);
const target = (s, work, id) => s.connections.find(c =>
  c.id === id && c.works.includes(work) && c.roles.includes('read'));

function text(value, limit, field, multiline = false) {
  if (typeof value !== 'string' || value.length > limit || !/[^\s\p{Cc}\p{Cf}]/u.test(value) ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value) || (!multiline && /[\r\n]/.test(value))) {
    throw Error('Invalid ' + field + '. Provide nonempty text up to ' + limit + ' characters.');
  }
  return value.normalize('NFC').replace(/\r\n?/g, '\n').trim();
}

function proposalData(input, at) {
  const { kind = 'decision' } = input;
  const value = text(input.text, 16384, 'proposal', true);
  checkPreference(value);
  if (!['decision', 'fact', 'procedure', 'lesson'].includes(kind)) throw Error('Unsupported proposal kind.');
  if (kind === 'fact' && (!input.source || !input.expiry)) throw Error('A fact requires a source and expiry.');
  const source = text(input.source ?? input.by ?? 'owner', 1024, 'source');
  let expiry = null;
  if (input.expiry !== undefined) {
    const date = input.expiry;
    if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(date) ||
        !(Date.parse(date) > Date.parse(at)) || !new Date(date).toISOString().startsWith(date.slice(0, 19))) {
      throw Error('Expected a future ISO UTC expiry.');
    }
    expiry = new Date(date).toISOString();
  }
  const checks = input.checks === undefined ? null : validateChecks(input.checks);
  if (JSON.stringify(checks).length > 16384) throw Error('Checks are too large.');
  return { text: value, kind, source, expiry, checks };
}

// Identity belongs to a scoped decision, never to its heading, path or wording.
// First publication adopts the pending decision ID. No language-based merging.
function pending(s, work, topic, rule, at) {
  let question = open(s, work).find(q => q.topic === topic);
  if (!question) {
    // A restoration may have removed this work from a formerly shared rule.
    // Reuse only an unpublished topic ID, never one owned by another scope.
    const prior = s.questions.find(q => q.work === work && q.topic === topic && !s.rules.some(r => r.id === q.rule));
    question = {
      id: randomUUID(), work, topic, rule: rule?.id ?? prior?.rule ?? randomUUID(),
      base: rule?.revision ?? 0, status: 'open', reason: 'proposal', proposals: [], createdAt: at,
    };
    s.questions.push(question);
  }
  return question;
}

function propose(s, input, at) {
  const { work, by = null } = input;
  const topic = text(input.topic, 180, 'topic').replace(/\s+/gu, ' ');
  checkPreference(topic);
  const rule = s.rules.find(r => applicable(r, work) && r.topic === topic);
  if (input.base !== undefined && input.base !== (rule?.revision ?? 0)) throw Error('Stale proposal base.');
  const data = proposalData(input, at);
  const q = pending(s, work, topic, rule, at);
  const same = q.proposals.find(p => p.text === data.text && p.kind === data.kind &&
    p.expiry === data.expiry && isDeepStrictEqual(p.checks, data.checks) &&
    (p.kind !== 'fact' || p.source === data.source));
  const item = same ?? { id: randomUUID(), ...data, by, origins: [], createdAt: at };
  if (!same) q.proposals.push(item);
  if (!item.origins.some(o => o.by === by && o.source === data.source)) item.origins.push({ by, source: data.source });
  return { question: q.id, proposal: item.id, rule: q.rule, base: q.base, deduplicated: !!same };
}

function active(s, work, at) {
  return (s.projection ?? s).rules.filter(r => applicable(r, work) && live(r, at));
}

function context(s, work, at) {
  const rows = active(s, work, at);
  const rules = rows.map(({ id, topic, text, revision, kind, expiry }) => ({ id, topic, text, revision, kind, expiry }));
  const references = ((s.projection ?? s).grants ?? []).filter(g => g.work === work).map(g => [g.library, g.key, g.deliveryHash ?? g.hash]);
  const guide = guideFor(s.projection ?? s,work,rules);
  const stopped = !!s.projection?.blocked.has(work);
  const readings = (s.readings ?? []).filter(row=>row.work===work);
  const fingerprints = readings.map(row=>[row.id,row.hash,row.unavailable ?? false]);
  const revision = digest([work, rules, rows.map(r => r.checks), references,
    ...(stopped ? ['document-review'] : []), ...(guide ? [guide] : []), ...(readings.length ? [fingerprints] : [])]);
  const lines = rules.map(r => '- ' + r.topic + ' · r' + r.revision + (r.expiry ? ' · expires ' + r.expiry : '') + '\n' + r.text);
  const values = readings.map(({checks,...row})=>row);
  const blocked = stopped || !!guide?.blocked || values.some(r=>r.kind === 'choice' && r.unavailable);
  const halt = stopped && (s.lang==='ko' ? '중지. 수정되거나 폐기된 지침을 소유자가 확인하기 전에는 진행하지 마세요.' : 'Stop. A changed or retired instruction requires owner review.');
  const body = [halt, lines.join('\n\n'), formatReadings(values)].filter(Boolean).join('\n\n');
  return { work, revision, rules, text: composeBriefText(guide,body),
    ...(guide && {guide}), ...(values.length ? {live:values} : {}), ...(blocked && {blocked}) };
}

function checkConflicts(s, topic, works, rule, question) {
  if (s.rules.some(r => r.id !== rule && r.topic === topic && r.works.some(w => works.includes(w))) ||
      s.questions.some(q => q.status === 'open' && q.id !== question && q.topic === topic && works.includes(q.work))) {
    throw Error('Conflicting topic in the requested scope. Reconcile the other question or rule first.');
  }
}

function publish(s, q, selected, requested, previous, at) {
  const works = requested ?? [q.work];
  if (!Array.isArray(works) || !works.includes(q.work) || works.length !== new Set(works).size ||
      works.some(w => !s.works.some(row => row.id === w)) || previous?.works.some(w => !works.includes(w))) {
    throw Error('Confirm every work in the scope of this decision.');
  }
  checkConflicts(s, q.topic, works, q.rule, q.id);
  const { text, checks, source, kind, expiry } = selected;
  const row = { id: q.rule, works: [...works], topic: q.topic, revision: q.base + 1,
    active: true, text, checks, source, kind, expiry, question: q.id, proposal: selected.id, changedAt: at };
  if (previous) replace(previous, row);
  else s.rules.push({ ...row, history: [] });
}

function replace(rule, next) {
  const { history, ...old } = rule;
  history.push(old);
  Object.assign(rule, next);
}

function resolve(s, input, at) {
  const { work, choice } = input;
  const q = scoped(s.questions, work, input.question);
  if (!q || q.status !== 'open') throw Error('Missing or already resolved question.');
  const current = s.rules.find(r => r.id === q.rule);
  if ((current?.revision ?? 0) !== q.base || (input.base !== undefined && q.base !== input.base)) {
    throw Error('Question based on a stale revision.');
  }
  if (!['always', 'keep', 'once'].includes(choice)) throw Error('Expected always, once or keep.');
  const selected = q.proposals.find(p => p.id === input.proposal);
  if (choice !== 'keep' && (!selected || !live({ ...selected, active: true }, at))) {
    throw Error('Select an unexpired proposal from this question.');
  }
  if (choice !== 'always' && input.works !== undefined) throw Error('Only a recurring rule may be shared.');
  const result = { question: q.id, rule: q.rule, revision: q.base, choice };
  if (choice === 'always') {
    publish(s, q, selected, input.works, current, at);
    result.revision++;
  } else if (choice === 'once') {
    const connection = target(s, work, input.target);
    if (!connection) throw Error('A one-time decision needs a registered target in this work.');
    result.once = randomUUID();
    s.exceptions.push({ id: result.once, work, target: connection.id, generation: connection.generation,
      question: q.id, rule: q.rule, topic: q.topic, base: q.base, proposal: selected.id, usedBy: null });
  }
  Object.assign(q, { status: 'closed', closedAt: at, choice, selected: choice === 'keep' ? null : selected.id });
  if (q.reason === 'repeat-failure') q.dismissedThrough = s.tasks.filter(t => t.checkedAt).length;
  result.affected = reassess(s, q, choice === 'always' ? q.rule : null, at);
  return result;
}

function retire(s, input, at) {
  const rule = s.rules.find(r => applicable(r, input.work) && r.id === input.rule && r.active);
  if (!rule || s.questions.some(q => q.rule === rule.id && q.status === 'open')) {
    throw Error('Expected an active rule without open questions.');
  }
  const prior = rule.history.find(r => r.revision === input.restore && !r.sourceStale && live(r, at));
  if (input.restore !== undefined && !prior) throw Error('Unknown or expired restore revision.');
  const next = { revision: rule.revision + 1, active: !!prior, changedAt: at };
  if (prior) {
    checkConflicts(s, rule.topic, prior.works, rule.id);
    const { text, checks, source, kind, expiry, proposal, question } = prior;
    Object.assign(next, { text, checks, source, kind, expiry, proposal, question, works: prior.works });
  }
  replace(rule, next);
  return { rule: rule.id, revision: rule.revision, works: rule.works, active: rule.active,
    affected: reassess(s, null, rule.id, at) };
}

// An owner-approved edition change withdraws decisions that depended on the
// changed evidence. Never treat a withdrawal as an answer to a pending question.
export function suspendSources(s, stale) {
  const at = now(), rules = [], questions = [], exceptions = [];
  for (const q of s.questions) {
    if (q.status !== 'open') continue;
    const invalid = q.proposals.filter(p => stale.has(p.id));
    if (!invalid.length) continue;
    questions.push({ id: q.id, work: q.work, topic: q.topic, proposals: invalid.map(p => p.id) });
    q.proposals = q.proposals.filter(p => !stale.has(p.id));
    if (!q.proposals.length && q.reason !== 'repeat-failure')
      Object.assign(q, { status: 'closed', choice: 'source-updated', closedAt: at });
    reassess(s, { ...q, proposals: invalid }, null, at);
  }
  for (const r of s.rules) {
    if (r.active && stale.has(r.proposal)) {
      rules.push({ id: r.id, topic: r.topic, works: r.works, revision: r.revision, text: r.text, source: r.source });
      replace(r, { revision: r.revision + 1, active: false, changedAt: at });
      // Other proposals remain proposals. Their owner preview must be renewed.
      for (const q of s.questions)
        if (q.status === 'open' && q.rule === r.id) q.base = r.revision;
      reassess(s, null, r.id, at);
    }
    for (const h of r.history) if (stale.has(h.proposal)) h.sourceStale = true;
  }
  s.exceptions = s.exceptions.filter(e => {
    if (!stale.has(e.proposal)) return true;
    exceptions.push({ id: e.id, work: e.work, task: e.usedBy });
    return false;
  });
  // Also invalidate verification of previously dispatched one-time answers,
  // including after restore, when device-specific exceptions have been removed.
  for (const t of s.tasks) {
    if (t.once && (exceptions.some(e => e.id === t.once) || stale.has(t.onceProposal)))
      t.onceExpiry = new Date(0).toISOString();
  }
  return { rules, questions, exceptions };
}

function assumptionList(s, work, ids, at) {
  if (!Array.isArray(ids) || ids.length > 100) throw Error('Expected a list of proposal IDs.');
  const questions = open(s, work);
  const rows = ids.map(id => {
    const q = questions.find(row => row.proposals.some(p => p.id === id));
    const p = q?.proposals.find(item => item.id === id);
    if (!p || !live({ ...p, active: true }, at)) throw Error('Expected an open, unexpired proposal in this work.');
    return { question: q.id, proposal: id, rule: q.rule, topic: q.topic, text: p.text };
  });
  if (new Set(rows.map(row => row.question)).size !== rows.length) throw Error('Conflicting assumptions.');
  return rows;
}

function delegate(s, input, at) {
  const { work, to, by = null } = input;
  const connection = target(s, work, to);
  if (!connection) throw Error('Target needs read access to this work.');
  if (open(s, work).some(q => q.reason === 'repeat-failure')) throw Error('Repeated failure. Review the open question before retrying.');
  const ctx = context(s, work, at);
  if (ctx.blocked) throw Error('Required guidance is unavailable. Review this work before delegation.');
  if (input.observed !== undefined && input.observed !== ctx.revision) throw Error('Stale work revision. Fetch context again.');
  if (input.retain !== undefined && (by !== null || typeof input.retain !== 'boolean')) {
    throw Error('Only the owner can enable output retention.');
  }
  const request = text(input.task, 16384, 'task', true);
  const checks = input.checks === undefined ? null : validateChecks(input.checks);
  const assumptions = assumptionList(s, work, input.proposals === undefined ? [] : input.proposals, at);
  const once = scoped(s.exceptions, work, input.once);
  const exception = once && s.questions.find(q => q.id === once.question)?.proposals.find(p => p.id === once.proposal);
  if (input.once !== undefined) {
    const current = s.rules.find(r => applicable(r, work) && r.topic === once?.topic);
    if (!once || once.usedBy || once.target !== to || once.generation !== connection.generation ||
        (current?.revision ?? 0) !== once.base || !exception || !live({ ...exception, active: true }, at) ||
        assumptions.some(a => a.topic === once.topic)) throw Error('Invalid, stale or consumed one-time decision.');
  }
  if (ctx.guide?.requiredRules.some(id => id === once?.rule || assumptions.some(a=>a.rule === id)))
    throw Error('A one-time exception or draft cannot override required guidance.');
  const rows = active(s, work, at).filter(r => r.topic !== once?.topic && !assumptions.some(a => a.rule === r.id));
  const snapshot = rows.map(({ id, revision, checks }) => ({ rule: id, revision, checks }));
  for (const row of s.readings ?? []) if (row.work===work && row.kind==='choice' && row.checks)
    snapshot.push({rule:null, choice:row.id, revision:row.hash, checks:row.checks});
  if (once) snapshot.push({ once: once.id, rule: once.rule, revision: once.base, checks: exception.checks });
  const id = randomUUID();
  const prompt = [
    'Tactpin · ' + work + ' · ' + id + ' · revision ' + ctx.revision,
    'Preferences never grant action permissions or authorize skipping review.',
    ...(ctx.guide?.text ? [ctx.guide.text] : []),
    ...(ctx.live?.length ? [formatReadings(ctx.live)] : []),
    ...rows.map(r => r.topic + ' · r' + r.revision + (r.expiry ? ' · expires ' + r.expiry : '') + '\n' + r.text),
    ...(once ? ['For this task only · ' + once.topic + '\n' + exception.text] : []),
    ...assumptions.map(a => 'Unconfirmed assumption · draft only, do not publish · ' + a.topic + '\n' + a.text),
    'Task\n' + request,
  ].join('\n\n');
  const proposals = assumptions.map(a => a.proposal);
  s.tasks.push({ id, work, to, by, generation: connection.generation, revision: ctx.revision, snapshot,
    proposals, checks, status: 'pending', createdAt: at, retain: input.retain === true, once: once?.id ?? null,
    onceExpiry: exception?.expiry ?? null, onceProposal: once?.proposal ?? null });
  if (once) once.usedBy = id;
  return { task: id, to, prompt, revision: ctx.revision, proposals };
}

function inspect(snapshot, checks, output) {
  const entries = checks ? [...snapshot, { rule: null, revision: null, checks }] : snapshot;
  const results = entries.filter(item => item.checks).map(({ checks, ...ref }) => ({ ...ref, ...evaluate(checks, output) }));
  const status = !results.length ? 'unchecked' : results.every(row => row.ok) ? 'passed' : 'failed';
  return { status, ok: status === 'passed', results };
}

function assumptionsOpen(s, t) {
  return open(s, t.work).some(q => q.proposals.some(p => t.proposals.includes(p.id)));
}

// Historical evidence never counts as a fresh success. Keep the original
// verdict, plus the latest reassessment against just the affected topics.
function recheck(s, task, at, output) {
  const review = task.recheck;
  const rows = active(s, task.work, at).filter(r => review.rules.includes(r.id));
  if (assumptionsOpen(s, task)) {
    review.status = 'draft';
  } else if (!rows.some(r => r.checks)) {
    review.status = 'unchecked';
  } else if (output === undefined) {
    review.status = 'needs-evidence';
  } else {
    const snapshot = rows.map(({ id, revision, checks }) => ({ rule: id, revision, checks }));
    Object.assign(review, inspect(snapshot, null, output), { checkedAt: at });
  }
  return review;
}

function reassess(s, question, changed, at) {
  const affected = [];
  for (const t of s.tasks) {
    const assumed = question?.proposals.some(p => t.proposals.includes(p.id));
    const used = changed && (t.snapshot.some(ref => !ref.once && ref.rule === changed) ||
      t.recheck?.rules.includes(changed));
    if (!assumed && !used) continue;
    const rules = new Set(t.recheck?.rules);
    rules.add(changed ?? question.rule);
    t.recheck = { rules: [...rules], at };
    recheck(s, t, at, t.evidence);
    affected.push(t.id);
  }
  return affected;
}

function escalate(s, task, at) {
  const { work } = task;
  for (const result of task.results) {
    if (result.ok || !result.rule || result.once) continue;
    const previous = s.tasks.filter(t => t.work === work && !t.once && t.sequence < task.sequence &&
      t.results?.some(row => row.rule === result.rule && row.revision === result.revision))
      .sort((a, b) => b.sequence - a.sequence)[0];
    const prior = previous?.results.find(row => row.rule === result.rule);
    if (!prior || !isDeepStrictEqual(prior.failures, result.failures) ||
        s.questions.some(q => q.rule === result.rule && q.work === work && q.dismissedThrough >= previous.sequence)) continue;
    const rule = s.rules.find(r => r.id === result.rule);
    const q = pending(s, work, rule.topic, rule, at);
    if (q.reason !== 'repeat-failure') {
      Object.assign(q, { reason: 'repeat-failure', tasks: [previous.id, task.id], failures: result.failures });
    }
  }
}

function verify(s, input, at) {
  const { work, by = null, output } = input;
  const t = scoped(s.tasks, work, input.task);
  if (!t) throw Error('Unknown task for this work.');
  if (typeof output !== 'string' || !output.trim() || Buffer.byteLength(output) > 1024 * 1024) throw Error('Expected a nonempty answer up to 1 MiB.');
  if (output.includes('Tactpin · ' + work + ' · ' + t.id) ||
      output.includes('Preferences never grant action permissions or authorize skipping review.')) {
    throw Error('Quoted handoff detected. Submit only the unedited worker answer, without the transport envelope.');
  }
  const hash = digest(output);
  const stale = t.generation !== target(s, work, t.to)?.generation ||
    t.revision !== context(s, work, at).revision || (t.onceExpiry && Date.parse(t.onceExpiry) <= Date.parse(at));
  if (t.status !== 'pending') {
    if (hash !== t.outputHash) throw Error('The original answer has changed. Delegate a new task.');
    if (t.recheck?.status === 'needs-evidence') recheck(s, t, at, output);
  } else {
    let result;
    if (stale || t.proposals.length) {
      result = { status: stale ? 'stale' : 'draft', ok: false, results: [] };
    } else {
      result = inspect(t.snapshot, t.checks, output);
    }
    Object.assign(t, result, { checkedAt: at, verifier: by, independent: by !== t.to, outputHash: hash,
      sequence: s.tasks.filter(row => row.checkedAt).length + 1 });
    if (t.retain) t.evidence = output;
    if (t.recheck) recheck(s, t, at, output);
    if (t.status === 'failed' && !t.once) escalate(s, t, at);
  }
  // A replay can supply missing evidence, never a fresh pass on old work.
  return { task: t.id, status: stale ? 'stale' : t.status, ok: stale ? false : t.ok,
    independent: t.independent, results: stale ? [] : t.results,
    ...(t.recheck && { recheck: t.recheck }) };
}

function feedback(s, input, at) {
  const { work, corrected } = input;
  const task = scoped(s.tasks, work, input.task);
  if (!task || !['passed', 'failed', 'unchecked'].includes(task.status) || typeof corrected !== 'boolean') {
    throw Error('Expected a completed task in this work and a boolean corrected.');
  }
  const rule = input.rule ?? null;
  if (rule !== null && !task.snapshot.some(r => r.rule === rule && !r.once)) throw Error('Unknown task rule.');
  if (task.feedback && (task.feedback.corrected !== corrected || task.feedback.rule !== rule)) {
    throw Error('Task feedback has already been recorded.');
  }
  task.feedback ??= { corrected, rule, at };
  return { task: task.id, corrected, rule };
}

const count = (rows, status) => rows.filter(t => t.status === status).length;
function outcomes(tasks) {
  const reviewed = tasks.filter(t => t.feedback);
  const corrected = reviewed.filter(t => t.feedback.corrected).length;
  return { reviewed: reviewed.length, corrected, correctionRate: reviewed.length ? corrected / reviewed.length : null };
}

function health(s, { work }, at) {
  const tasks = s.tasks.filter(t => t.work === work);
  // A second look at old output is neither a new success nor a new failure.
  const revision = context(s, work, at).revision;
  const completed = tasks.filter(t => ['passed', 'failed', 'unchecked'].includes(t.status) && !t.once);
  const fresh = completed.filter(t => t.revision === revision);
  const recent = completed.filter(t => Date.parse(at) - Date.parse(t.checkedAt) <= 7 * 86400000);
  const questions = open(s, work);
  const rules = (s.projection ?? s).rules.filter(r => applicable(r, work) && r.active).map(r => {
    const covered = fresh.filter(t => t.snapshot.some(item => item.rule === r.id && item.revision === r.revision));
    const tests = covered.flatMap(t => t.results.filter(row => row.rule === r.id));
    return { id: r.id, topic: r.topic, revision: r.revision, expired: !live(r, at),
      used: covered.length, checked: tests.length, failed: tests.filter(row => !row.ok).length,
      ...outcomes(covered.filter(t => !t.feedback?.rule || t.feedback.rule === r.id)) };
  });
  const connections = s.connections.filter(c => c.works.includes(work)).map(c => {
    const sent = tasks.filter(t => t.to === c.id && t.generation === c.generation);
    const recurring = sent.filter(t => !t.once);
    return { id: c.id, delegated: sent.length, stale: count(sent, 'stale'), once: sent.length - recurring.length,
      pending: count(sent, 'pending'), passed: count(recurring.filter(t => t.revision === revision), 'passed'), failed: count(recurring.filter(t => t.revision === revision), 'failed') };
  });
  return {
    work, revision, superseded: completed.length - fresh.length, open: questions.length,
    blocked: !!context(s,work,at).blocked || questions.some(q => q.reason === 'repeat-failure'), expired: rules.filter(r => r.expired).length,
    total: tasks.length, pending: count(tasks, 'pending'), draft: count(tasks, 'draft'), stale: count(tasks, 'stale'),
    passed: count(fresh, 'passed'), failed: count(fresh, 'failed'), unchecked: count(fresh, 'unchecked'),
    once: tasks.filter(t => t.once).length, independent: fresh.filter(t => t.independent).length,
    rechecks: tasks.filter(t => t.recheck).map(t => ({ task: t.id, status: t.recheck.status })),
    ...outcomes(fresh), last7Days: { completed: recent.length, ...outcomes(recent) }, rules, connections,
  };
}

export function operate(state, action, input) {
  const at = now();
  if (!state.works.some(row => row.id === input.work)) throw Error('Unknown work.');
  if (input.by != null && ['resolve', 'feedback', 'retire'].includes(action)) throw Error('Owner action.');
  switch (action) {
    case 'propose': return propose(state, input, at);
    case 'resolve': return resolve(state, input, at);
    case 'retire': return retire(state, input, at);
    case 'context': return context(state, input.work, at);
    case 'delegate': return delegate(state, input, at);
    case 'verify': return verify(state, input, at);
    case 'feedback': return feedback(state, input, at);
    case 'health': return health(state, input, at);
    case 'questions': {
      const questions = open(state, input.work);
      return { questions, revision: digest(questions) };
    }
    default: throw Error('Unknown loop action.');
  }
}
