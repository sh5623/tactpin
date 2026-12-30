import { randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, resolve, sep } from 'node:path';
import { binding, current, checkPreference, plainFile, validId, mapText, render } from './projects.mjs';
import { profilePath } from './adapter.mjs';
import { active, compose, fingerprint, loadState, mutate, saveState } from './records.mjs';
import { checkInterviewResolution } from './interviews.mjs';
import { delegate, verify } from './tasks.mjs';
import { validateChecks } from './evaluate.mjs';
import { noteStatus, refreshProject, reviewMap, standalone } from './workspace.mjs';
import { deliveryStatus } from './delivery.mjs';

export const actions = ['context', 'inbox', 'queue', 'review', 'resolve', 'delegate', 'verify', 'status', 'review-map', 'refresh', 'teach'];
const now = () => new Date().toISOString();
const token = (...fields) => fingerprint(...fields).slice(0, 24);
const count = (rows, status) => rows.filter(r => r.status === status).length;

function line(value, limit) {
  if (typeof value !== 'string' || !value.trim() || /[\x00-\x1f\x7f]/.test(value) ||
      Buffer.byteLength(value) > limit) throw Error('Expected one nonempty line of at most ' + limit + ' UTF-8 bytes.');
  return value.normalize('NFC').trim();
}

// Facts must be literal, independently readable observations. Never import a file
// into the map or execute an inbox command. Only the supplied exact line is used.
function evidence(root, item) {
  if (item.kind !== 'fact') return null;
  const src = item.source;
  if (isAbsolute(src) || src.split(/[\\/]/).some(part => !part || part.startsWith('.')) ||
      !/\.(?:md|txt)$/i.test(src)) throw Error('Use a relative, non-hidden .md or .txt source in this checkout.');
  const path = resolve(root, src);
  if (!path.startsWith(root + sep) || !plainFile(path) || realpathSync(path) !== path ||
      lstatSync(path).size > 512 * 1024) throw Error('Unsafe, missing or oversized evidence file.');
  const data = readFileSync(path, 'utf8').normalize('NFC');
  const index = data.split(/\r?\n/).findIndex(l => l.trim() === item.text);
  if (index < 0) throw Error('Fact is absent from the named source. Check the exact line.');
  return { line: index + 1, digest: fingerprint(data) };
}

function find(state, id) {
  const rows = state.items.filter(item => item.id === id);
  if (!id || rows.length !== 1) throw Error('Expected an item in this project.');
  return rows[0];
}

function forWorkflow(bound, state, workflow) {
  if (workflow === undefined) return current(bound, state);
  if (!validId(workflow)) throw Error('Use a lowercase workflow ID, digits or hyphens.');
  // The entry point receives shared instructions. Add only the explicitly chosen
  // workflow to a brief and calculate its separate verification revision.
  const items = state.items.filter(i => !i.workflow || i.workflow === workflow)
    .map(i => i.workflow ? { ...i, workflow: undefined } : i);
  return current(bound, { ...state, items });
}

function preview(bound, state, item) {
  if (!['open', 'applied'].includes(item.status) || item.kind === 'gap') throw Error('Item cannot be promoted.');
  const proof = item.status === 'applied' ? item.proof : evidence(bound.root, item);
  const previous = active(state).find(i => i.kind === item.kind && i.topic === item.topic && i.workflow === item.workflow && i.id !== item.id);
  const context = forWorkflow(bound, state, item.workflow);
  const change = {
    project: bound.id, checkout: bound.root, agents: bound.entry.agents,
    revision: context.revision, item: item.id, kind: item.kind, topic: item.topic,
    action: item.status === 'applied' ? 'retire' : 'project', text: item.text,
    source: item.source, proof, origins: item.refs, replaces: previous?.text,
    ...(item.interview && { interview: item.interview }),
    workflow: item.workflow ?? null,
    ...(item.checks && { checks: item.checks, checkScope: item.workflow ? 'Only handoffs tagged ' + item.workflow :
      'All handoffs for this work until retired. Only the chosen handoff if used once.' }),
    destination: (item.kind === 'fact' ? 'lessons/' : 'judgment/') + bound.id + '.tactpin.md',
    scope: item.workflow ? 'Explicitly selected workflow only. Excluded from session startup.' :
      bound.standalone ? 'All briefs in this standalone space. Review again to retire.' :
      'All enrolled agents and linked worktrees for this project. Review again to retire.',
  };
  if (bound.lang === 'ko') {
    change.scope = item.workflow ? '지정한 업무 유형에서만 사용하며 시작 훅에는 포함하지 않습니다.' :
      bound.standalone ? '이 독립 업무의 모든 위임에 적용합니다.' : '등록된 에이전트와 연결된 작업 폴더에 적용합니다.';
    if (item.checks) change.checkScope = item.workflow ? item.workflow + ' 유형의 위임만 검사합니다.' :
      '이 업무의 모든 위임을 검사합니다. 일회성 선택은 지정한 위임 한 건만 검사합니다.';
  }
  return { ...change, confirm: token(change, bound.entry.identity) };
}

function publish(bound, state, item, choice, confirm, automatic = false) {
  const change = preview(bound, state, item);
  if (!automatic && (change.action !== choice || confirm !== change.confirm)) {
    throw Error('Missing or stale owner confirmation. Review this item again.');
  }
  if (automatic && (item.kind !== 'fact' || !bound.entry.autoFacts || !change.proof)) throw Error('Fact automation is not enabled.');
  if (choice === 'retire') {
    item.status = 'retired';
  } else {
    checkPreference(item.text);
    for (const old of active(state)) {
      if (old.kind === item.kind && old.topic === item.topic && old.workflow === item.workflow) {
        Object.assign(old, { status: 'replaced', replacedBy: item.id, closedAt: now() });
      }
    }
    item.status = 'applied';
    item.proof = change.proof;
    item.approval = automatic ? 'source-policy' : 'explicit-confirmation';
  }
  item.closedAt = now();
  // A shared correction must fit in each active workflow as well.
  if (!item.workflow) for (const tag of new Set(active(state).map(i => i.workflow).filter(Boolean))) {
    render(bound.id, compose(mapText(bound.brain, bound.id), state, tag));
  }
  const context = forWorkflow(bound, state, item.workflow);
  return { id: item.id, status: item.status, revision: context.revision };
}

function capture(bound, state, input) {
  if (!input || !['decision', 'fact'].includes(input.kind) ||
      Object.keys(input).some(k => !['kind', 'text', 'source', 'topic', 'gap', 'blocking', 'checks', 'workflow'].includes(k))) {
    throw Error('Expected kind (decision or fact), topic, text, source and optional gap.');
  }
  if (input.blocking !== undefined && (typeof input.blocking !== 'boolean' || input.kind !== 'decision')) throw Error('Only decisions may have a boolean blocking flag.');
  const kind = input.kind, topic = line(input.topic, 120), text = line(input.text, 500), source = line(input.source, 300);
  if (input.checks !== undefined && (kind !== 'decision' || Buffer.byteLength(JSON.stringify(input.checks)) > 4096)) {
    throw Error('Only decision proposals support checks, up to 4096 bytes.');
  }
  const checks = input.checks === undefined ? undefined : validateChecks(input.checks);
  checkPreference(text);
  const gap = input.gap ? find(state, input.gap) : null;
  if (gap && (gap.kind !== 'gap' || gap.status !== 'open')) throw Error('Expected an open verification gap.');
  const workflow = input.workflow === undefined ? gap?.workflow : input.workflow;
  if (workflow !== undefined && !validId(workflow)) throw Error('Use a lowercase workflow ID, digits or hyphens.');
  if (gap) checkInterviewResolution(bound, state, gap, 'route');
  const open = state.items.find(i => i.status === 'open' && i.kind === kind && i.topic === topic &&
    i.workflow === workflow && i.text === text && fingerprint(i.checks) === fingerprint(checks) && (kind !== 'fact' || i.source === source));
  const item = open ?? { id: randomUUID(), project: bound.id, kind, topic, text, source, refs: [], status: 'open', createdAt: now() };
  if (input.blocking) item.blocking = true;
  if (workflow) item.workflow = workflow;
  if (checks) item.checks = checks;
  if (!open) state.items.push(item);
  if (!item.refs.includes(source)) item.refs.push(source);
  if (gap) Object.assign(gap, { status: 'routed', routedTo: item.id, closedAt: now() });
  if (kind === 'fact') {
    evidence(bound.root, item);
    if (bound.entry.autoFacts && item.source === 'docs/tactpin-facts.md') {
      return publish(bound, state, item, 'project', null, true);
    }
  }
  return { id: item.id, status: item.status, merged: Boolean(open), sources: item.refs.length };
}

function resolveItem(bound, state, opts) {
  const item = find(state, opts.item);
  checkInterviewResolution(bound, state, item, opts.choice);
  if (['project', 'retire'].includes(opts.choice)) return publish(bound, state, item, opts.choice, opts.confirm);
  if (item.status !== 'open') throw Error('Only open items can be closed.');
  if (opts.choice === 'once' && item.kind === 'decision') item.status = 'once';
  else if (opts.choice === 'reject') item.status = 'rejected';
  else throw Error('Only decisions may be used once. Choose once, reject, project or retire.');
  item.closedAt = now();
  return { id: item.id, status: item.status };
}

// The same proposal validation as inbox, without persisting a draft during preview.
function teach(bound, state, opts, input) {
  if (!input?.checks || typeof input.workflow !== 'string' ||
      Object.keys(input).some(k => !['workflow','topic','text','checks'].includes(k))) {
    throw Error('Provide workflow, topic, text and literal checks for one correction.');
  }
  const proposal = capture(bound, state, { ...input, kind: 'decision', source: 'direct review' });
  if (proposal.merged) throw Error('A matching question is pending. Use queue and review it first.');
  const item = find(state, proposal.id);
  const review = preview(bound, state, item);
  const display = { ...review };
  delete display.item;
  delete display.confirm;
  const choice = opts.choice ?? 'project';
  if (!['project','once'].includes(choice)) throw Error('Choose project or once.');
  const plan = { ...display, action: choice, checkScope: choice === 'once' ?
    (bound.lang === 'ko' ? '선택한 위임 한 건에만 적용합니다.' : 'One selected handoff') : review.checkScope };
  const confirm = token('teach', bound.entry, plan);
  if (!opts.apply) return { ...plan, applied: false, confirm };
  if (opts.confirm !== confirm) throw Error('Review the exact preference, workflow and checks before applying.');
  const result = resolveItem(bound, state, { item: item.id, choice, confirm: review.confirm });
  return { ...result, applied: true, workflow: item.workflow };
}

function metrics(state) {
  const { items, tasks } = state;
  return { project: state.project, open: count(items, 'open'), applied: active(state).length,
    once: count(items, 'once'), unusedOnce: items.filter(i => i.status === 'once' && !i.usedBy).length,
    gaps: items.filter(i => i.kind === 'gap' && i.status === 'open').length,
    tasks: { total: tasks.length, pending: count(tasks, 'pending'), passed: count(tasks, 'passed'),
      failed: count(tasks, 'failed'), stale: count(tasks, 'stale') } };
}

export function workflow(action, opts, brain, input) {
  const { home, env, project, observed, session } = opts;
  const run = () => {
    const bound = opts.space ? standalone(brain, opts.space, opts.agent, opts.binding) :
      binding(brain, opts.agent, project, profilePath(opts.agent, home, env), opts.binding);
    const { agent, profile } = bound;
    if (bound.manual && (observed !== undefined || session !== undefined)) {
      throw Error('Manual delivery has no startup receipts. Use a fresh handoff.');
    }
    if (action === 'review-map') return reviewMap(bound, opts);
    if (action === 'refresh') return { id: bound.id, warnings: refreshProject(brain, bound.id), note: noteStatus(bound) };
    const state = loadState(brain, bound.id);
    if (action === 'queue') return state.items;
    if (action === 'status') {
      const base = mapText(brain, bound.id);
      const valid = fingerprint(base) === bound.entry.base;
      return { ...metrics(state), note: noteStatus(bound), title: bound.entry.title,
        basePreference: !valid ? 'changed' : base === '# ' + (bound.entry.title || bound.id) ? 'empty' : 'approved',
        additionalApproved: active(state).length, workflows: [...new Set(active(state).map(i => i.workflow).filter(Boolean))],
        delivery: bound.manual ? 'manual' : 'auto', standalone: !!bound.standalone };
    }
    if (action === 'review') return preview(bound, state, find(state, opts.item));
    const tag = action === 'verify' ? state.tasks.find(row => row.id === opts.task)?.workflow :
      action === 'delegate' ? input?.workflow : opts.workflow;
    const context = forWorkflow(bound, state, tag);
    const { id, revision, text } = context;
    const evidence = bound.manual ? { state: 'manual', evidence: 'none' } :
      deliveryStatus(brain, { id, agent, profile, epoch: bound.epoch, sessionId: session, observed,
        revision: tag ? current(bound, state).revision : revision });
    if (action === 'context') return { id, title: bound.entry.title, agent, revision, text, host: evidence, note: noteStatus(bound),
      ...(tag && { workflow: tag, startupRevision: current(bound, state).revision }) };
    let result;
    if (action === 'teach') {
      result = teach(bound, state, opts, input);
      if (!opts.apply) return result;
    } else if (action === 'inbox') result = capture(bound, state, input);
    else if (action === 'resolve') result = resolveItem(bound, state, opts);
    else if (action === 'delegate') {
      if ((session !== undefined || observed !== undefined) && !['current', 'delivered'].includes(evidence.state)) {
        throw Error('Session is stale or unknown. Start a fresh worker and check its revision.');
      }
      result = delegate(state, context, input);
    } else if (action === 'verify') result = verify(state, context, opts.task, input);
    else throw Error('Unknown workflow action.');
    const warnings = [...saveState(brain, state), ...refreshProject(brain, id)];
    if (result.status === 'applied' || result.status === 'retired') {
      const actual = forWorkflow(bound, loadState(brain, id), find(state, result.id).workflow);
      if (result.revision !== actual.revision) throw Error('Post-write revision mismatch. Inspect private state.');
    }
    return warnings.length ? { ...result, warnings } : result;
  };
  const readonly = ['queue', 'status', 'review', 'context'].includes(action) ||
    (action === 'review-map' && !opts.confirm) || (action === 'teach' && !opts.apply);
  return readonly ? run() : mutate(brain, run);
}
