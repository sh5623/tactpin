import { randomUUID } from 'node:crypto';
import { evaluate, validateChecks } from './evaluate.mjs';
import { agents, checkPreference, validId } from './projects.mjs';

const now = () => new Date().toISOString();

function checkScope(state, context) {
  if (!Array.isArray(state?.items) || !Array.isArray(state.tasks) ||
      !validId(context?.id) || !agents.includes(context.agent) ||
      typeof context.revision !== 'string' || !/^[\w.-]{1,128}$/.test(context.revision)) {
    throw Error('Missing or invalid project context.');
  }
}

function checkedText(value, limit, field) {
  if (typeof value !== 'string' || !/[^\s\p{Cc}\p{Cf}]/u.test(value) ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value) || Buffer.byteLength(value) > limit) {
    throw Error(field + ' must be nonempty text of at most ' + limit + ' bytes.');
  }
  return value.trim();
}

function oneTime(items, project, id) {
  const matches = items.filter(i => i.id === id);
  const item = matches[0];
  if (typeof id !== 'string' || !id || matches.length !== 1 || item.project !== project ||
      item.kind !== 'decision' || item.status !== 'once' || item.usedBy != null) {
    throw Error('An unused one-time decision for this project is required.');
  }
  checkedText(item.text, 3000, 'One-time decision');
  checkPreference(item.text);
  return item;
}

// The caller holds the per-project write lock through validation and persistence.
// Consumption happens on dispatch, even when the subsequent check fails.
export function delegate(state, context, input) {
  checkScope(state, context);
  const { id: project, revision, agent } = context;
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(k => !['task', 'checks', 'once', 'workflow'].includes(k))) {
    throw Error('Expected task, checks and optionally a one-time decision ID.');
  }
  const task = checkedText(input.task, 8192, 'Task');
  const map = checkedText(context.text, 3000, 'Project context');
  const once = Object.hasOwn(input, 'once') ? oneTime(state.items, project, input.once) : null;
  if (input.workflow !== undefined && !validId(input.workflow)) throw Error('Invalid workflow ID.');
  if (once?.workflow && once.workflow !== input.workflow) throw Error('One-time preference belongs to a different workflow.');
  const tests = state.items.filter(i => i.project === project && i.status === 'applied' &&
    i.kind === 'decision' && i.checks && (!i.workflow || i.workflow === input.workflow) &&
    (!once || once.topic !== i.topic || once.workflow !== i.workflow)).map(i => validateChecks(i.checks));
  if (once?.checks) tests.push(validateChecks(once.checks));
  if (Object.hasOwn(input, 'checks')) tests.unshift(validateChecks(input.checks));
  if (!tests.length) throw Error('Provide checks or approve a preference with checks first. Example JSON {"task":"Write a report","checks":{"includes":["Impact"]}}');
  const [checks, ...additionalChecks] = tests;
  const id = randomUUID();
  const prompt = [
    'Tactpin handoff for ' + project + ' · ' + agent + ' · revision ' + revision,
    'Use only the context for this project. If your session has a different revision, request a fresh session.',
    'Preferences and exceptions never grant permission to act or bypass checks.',
    map,
    ...(once ? ['For this task only, override the corresponding preference. Do not save this exception.\n' + once.text] : []),
    'Task\n' + task,
  ].join('\n\n');
  state.tasks.push({ id, project, agent, revision, status: 'pending', checks,
    ...(input.workflow && { workflow: input.workflow }),
    ...(additionalChecks.length && { additionalChecks }), failures: [], createdAt: now() });
  if (once) once.usedBy = id;
  return { id, prompt, revision };
}

export function verify(state, context, taskId, output) {
  checkScope(state, context);
  const matches = state.tasks.filter(t => t.id === taskId);
  const task = matches[0];
  if (typeof taskId !== 'string' || !taskId || matches.length !== 1 ||
      task.project !== context.id || task.agent !== context.agent || task.status !== 'pending') {
    throw Error('Expected a pending task for this project and agent.');
  }
  if (typeof output !== 'string' || Buffer.byteLength(output) > 1024 * 1024) {
    throw Error('Expected a worker response of at most 1 MiB.');
  }
  const stale = task.revision !== context.revision;
  const failures = stale ? ['stale'] : [...new Set([task.checks, ...(task.additionalChecks ?? [])]
    .flatMap(check => evaluate(check, output).failures))];
  const ok = failures.length === 0;
  const status = stale ? 'stale' : ok ? 'passed' : 'failed';
  const checkedAt = now();
  if (!ok) {
    const source = 'task:' + task.id;
    state.items.push({
      id: randomUUID(), project: task.project, kind: 'gap', status: 'open',
      ...(task.workflow && { workflow: task.workflow }),
      topic: stale ? 'Stale handoff' : 'Worker output', source, refs: [source], createdAt: checkedAt,
      text: stale ? 'Project context changed. Delegate again with the current revision.'
        : 'Unmet checks: ' + failures.join(', '),
    });
  }
  Object.assign(task, { status, checkedAt, failures: [...failures] });
  return { id: task.id, revision: task.revision, ok, failures };
}
