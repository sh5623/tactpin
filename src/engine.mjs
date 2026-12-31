import { capture, weekly, triage } from './inbox.mjs';
import { prepareUpgrade } from './upgrade.mjs';
import { configureQueue, syncQueue } from './queue.mjs';
import { randomUUID } from 'node:crypto';
import { join, dirname } from 'node:path';
import { lstatSync } from 'node:fs';
import { validId } from './projects.mjs';
import {
  checkRoot,
  current,
  digest,
  disk,
  locked,
  persist,
  read,
  release,
  restore,
  runtimePlan,
  stat,
} from './vault.mjs';
import { addWork, buildPages, locate, workBy } from './pages.mjs';
import { coverage, organize } from './coverage.mjs';
import {
  restoreGrants,
  assign,
  audit,
  previous,
  sourceProposal,
  noteProposal,
  previewImport,
  previewUpdate,
  publish,
  sources,
} from './library.mjs';
import { operate } from './loop.mjs';
import { hookWork, linkStatus, planLink } from './connectors.mjs';

const roles = ['read', 'delegate', 'propose', 'verify', 'notify'];
const rights = {
  context: 'read',
  sources: 'read',
  health: 'read',
  ack: 'read',
  delegate: 'delegate',
  verify: 'verify',
  propose: 'propose',
  capture: 'propose',
  questions: 'notify',
  claim: 'notify',
  sync: 'notify',
  delivered: 'notify',
};
const controlled = [
  'start',
  'restore',
  'work',
  'connect',
  'disconnect',
  'route',
  'release',
  'import',
  'update',
  'triage',
  'legacy',
  'assign',
  'organize',
  'publish',
  'trust',
  'resolve',
  'retire',
  'feedback',
];
const connection = (s, id) => s.connections.find((c) => c.id === id);
function allow(d, s, action, i) {
  if (i.by === undefined && i.generation === undefined) return;
  const c = connection(s, i.by);
  if (
    !c ||
    c.generation !== i.generation ||
    !c.works.includes(i.work) ||
    !Object.hasOwn(rights, action) ||
    (action === 'delegate' && !c.roles.includes('read')) ||
    !c.roles.includes(rights[action])
  )
    throw Error('Unregistered, stale or unauthorized connection.');
  if (!['installed', 'manual'].includes(linkStatus({ ...d, input: c }))) throw Error('Connection link needs review.');
  if (rights[action] === 'notify' && s.routes[i.work] !== i.by)
    throw Error('Only the selected sender can handle these questions.');
}
function unique(values, ok) {
  return Array.isArray(values) && values.length && new Set(values).size === values.length && values.every(ok);
}
function link(d, root, s, i, remove = false) {
  if (!validId(i.id)) throw Error('Give this connection a short lower-case ID.');
  let c = connection(s, i.id);
  if (remove) {
    if (!c) throw Error('Unknown connection.');
  } else {
    if (
      c ||
      !validId(i.host) ||
      !unique(i.works, (w) => s.works.some((row) => row.id === w)) ||
      !unique(i.roles ?? roles, (r) => roles.includes(r))
    )
      throw Error('Use a unique ID, host, known works and supported roles.');
    const mode = i.mode ?? 'agent',
      delivery = i.delivery ?? (mode === 'agent' ? 'manual' : 'skill');
    if (delivery !== 'skill' && (i.description !== undefined || i.invocation !== undefined))
      throw Error('Description and invocation apply only to skill delivery.');
    if (delivery !== 'hook' && [i.projectWorks, i.linkedWorktrees, i.pluginRoots].some(v => v !== undefined))
      throw Error('Use a hook for project routing options.');
    c = {
      id: i.id,
      host: i.host,
      works: i.works,
      roles: i.roles ?? roles,
      mode,
      delivery,
      generation: digest([s.id, s.sequence, i.id, d.home]),
      path: i.path,
      projects: i.projects,
      projectWorks: i.projectWorks,
      linkedWorktrees: i.linkedWorktrees,
      pluginRoots: i.pluginRoots,
      description: i.description,
      invocation: i.invocation,
    };
  }
  const plan = planLink({ ...d, root, state: s, input: c, remove });
  if (remove) {
    s.connections = s.connections.filter((x) => x !== c);
    for (const w of c.works) if (s.routes[w] === c.id) delete s.routes[w];
  } else {
    if (plan.summary.path) c.path = plan.summary.path;
    s.connections.push(c);
  }
  return { plan, c };
}
function dispatch(s, action, i) {
  const q = s.questions.find((q) => q.id === i.question && q.work === i.work && q.status === 'open');
  if (!q) throw Error('Question no longer open.');
  let item = s.dispatches.find((x) => x.question === i.question);
  if (action === 'release') {
    if (!item || i.reviewed !== true) throw Error('Inspect prior delivery before releasing the question.');
    s.dispatches = s.dispatches.filter((x) => x !== item);
    return { released: i.question };
  }
  if (!i.by) throw Error('Claim as the assigned sender.');
  if (action === 'claim') {
    if (connection(s, i.by).queues?.[i.work]) throw Error('Use the approved queue instead of a second sender.');
    if (item) throw Error('Question already claimed or sent. Check delivery before retrying.');
    item = {
      question: q.id,
      id: randomUUID(),
      by: i.by,
      generation: i.generation,
      revision: digest(q),
      status: 'claimed',
    };
    s.dispatches.push(item);
    return { ...item, details: q };
  }
  if (
    !item ||
    item.id !== i.claim ||
    item.by !== i.by ||
    item.generation !== i.generation ||
    item.revision !== digest(q) ||
    item.status !== 'claimed'
  )
    throw Error('Stale claim. Review delivery first.');
  item.status = 'sent';
  return { question: q.id, status: item.status };
}

// Owner-specified numeric feeds can renew observations, never executable instructions.
function observation(s, action, i) {
  const work = workBy(s, i.work).id,
    topic = i.topic;
  const old = s.sources.find((g) => g.work === work && g.topic === topic);
  if (action === 'trust' && i.revoke === true) {
    s.sources = s.sources.filter((g) => g !== old);
    return { work, topic, revoked: true };
  }
  const config =
    action === 'trust' ? { work, topic, file: i.file, field: i.field, unit: i.unit ?? '', ttlHours: i.ttlHours } : old;
  if (
    !config ||
    typeof topic !== 'string' ||
    !topic.trim() ||
    topic !== topic.trim() ||
    /\s\s|[\r\n]/.test(topic) ||
    !/^[a-zA-Z][a-zA-Z0-9_-]{0,60}$/.test(config.field) ||
    !Number.isInteger(config.ttlHours) ||
    config.ttlHours < 1 ||
    config.ttlHours > 720 ||
    !/^([\p{L}%]{0,12})$/u.test(config.unit)
  )
    throw Error('Review the metric field, unit and lifetime (1–720 hours).');
  if (typeof config.file !== 'string' || !config.file.startsWith('/') || !config.file.endsWith('.json'))
    throw Error('Choose an absolute local JSON source.');
  const raw = read(config.file, 65536),
    st = lstatSync(config.file);
  if (st.uid !== process.getuid() || st.mode & 0o022) throw Error('Use an owned, trusted source.');
  const record = JSON.parse(raw),
    value = record[config.field],
    at = Date.parse(record.observedAt);
  if (!Number.isFinite(value) || !Number.isFinite(at) || at > Date.now())
    throw Error('Expected a finite number and observedAt.');
  const expiry = new Date(at + config.ttlHours * 3600000).toISOString();
  if (Date.parse(expiry) <= Date.now()) throw Error('Source expired. Collect a fresh observation.');
  const label = topic + ' = ' + value + config.unit;
  const rule = s.rules.find((r) => r.works.includes(work) && r.topic === topic);
  if (
    s.questions.some((q) => q.work === work && q.status === 'open' && q.topic === topic) ||
    (rule &&
      (!old || rule.id !== old.rule || rule.revision !== old.revision || rule.works.length !== 1 || !rule.active))
  )
    throw Error('A human decision occupies this topic.');
  if (action === 'observe' && old.at >= at) throw Error('Waiting for a newer observation.');
  const q = operate(s, 'propose', {
    work,
    topic,
    text: label,
    kind: 'fact',
    expiry,
    source: 'metric/' + config.field + '@' + new Date(at).toISOString(),
  });
  const result = operate(s, 'resolve', { work, question: q.question, proposal: q.proposal, choice: 'always' });
  s.sources = s.sources.filter((g) => g !== old);
  s.sources.push({ ...config, rule: result.rule, revision: result.revision, at });
  return {
    work,
    topic,
    value,
    expiry,
    text: label,
    file: config.file,
    ttlHours: config.ttlHours,
    revision: result.revision,
  };
}

function execute(d, action, i) {
  const { confirm, ...input } = i;
  const old = current(d);
  let s = old?.state,
    root = old?.root,
    expected = old?.hash ?? null,
    rt;
  const writes = [],
    newIds = [];
  let result, plan, review;
  if (action === 'start' || action === 'restore') {
    if (old) throw Error('Already set up. Use status, work or connect.');
    root = input.root ?? join(d.home, 'Tactpin');
    checkRoot(d, root);
    rt = runtimePlan(d);
    if (action === 'restore') {
      const copy = restore(root);
      s = copy.state;
      expected = copy.hash;
      locate(root, s);
      result = {
        root,
        runtime: d.runtime,
        works: s.works,
        rules: s.rules.length,
        grants: s.grants.length,
        connections: [],
        hash: expected,
      };
      review = { ...result, active: s.rules.filter((r) => r.active), references: restoreGrants(root, s) };
    } else {
      if (stat(root) || !stat(dirname(root))?.isDirectory())
        throw Error('Choose an unused folder under an existing directory.');
      const lang = input.lang ?? 'en';
      if (!['ko', 'en'].includes(lang)) throw Error('Use ko or en.');
      s = {
        schema: 8,
        layout: 'english',
        memos: [],
        id: digest([root, lang, input.work, d.home]),
        lang,
        sequence: 0,
        works: [],
        connections: [],
        routes: {},
        dispatches: [],
        rules: [],
        questions: [],
        exceptions: [],
        tasks: [],
        libraries: [],
        events: [],
        grants: [],
        receipts: [],
        sources: [],
        views: {},
      };
      addWork(s, input.work, input.title, input.group);
      newIds.push(input.work);
      const { c, plan: p } = link(d, root, s, {
        ...input,
        id: input.id ?? input.host ?? 'local',
        host: input.host ?? 'local',
        works: [input.work],
      });
      plan = p;
      result = { work: input.work, root, runtime: d.runtime, connection: c, link: p.summary };
    }
  } else {
    if (!old) throw Error('Use start first or restore a trusted folder.');
    allow(d, s, action, input);
    if (action === 'status') {
      return {
        version: release,
        runtime: d.runtime,
        root,
        works: s.works,
        connections: s.connections.map((c) => ({ ...c, status: linkStatus({ ...d, input: c }) })),
        libraries: s.libraries.map((l) => ({ id: l.id, work: l.work, files: l.files.length })),
        routes: s.routes,
        sequence: s.sequence,
      };
    }
    if (action === 'weekly') return weekly(root, s, input);
    if (action === 'history') return previous(root, s, input, action);
    if (action === 'sources') return sources(root, s, input);
    if (action === 'coverage') return coverage(root, s, input);
    if (action === 'audit') return audit(root, s, input);
    if (action === 'context') {
      const ctx = operate(s, action, input);
      return {
        ...ctx,
        references: s.grants
          .filter((g) => g.work === input.work)
          .map((g) => ({ library: g.library, key: g.key, hash: g.hash, passages: g.ranges?.length ?? 1 })),
      };
    }
    if (action === 'questions') {
      const pending = operate(s, action, input);
      return {
        ...pending,
        sender: s.routes[input.work] ?? null,
        deliveryMode: connection(s, s.routes[input.work])?.queues?.[input.work] ? 'queue' : 'manual',
        questions: pending.questions.map((q) => ({
          ...q,
          delivery: s.dispatches.find((x) => x.question === q.id)?.status ?? 'pending',
          reply: s.dispatches.find((x) => x.question === q.id)?.reply,
        })),
      };
    }
    if (action === 'health') {
      const h = operate(s, action, input);
      h.connections = h.connections.map((row) => {
        const c = connection(s, row.id);
        const receipt = s.receipts.find(
          (r) => r.by === row.id && r.generation === c.generation && r.work === input.work,
        );
        return {
          ...row,
          link: linkStatus({ ...d, input: c }),
          received: !receipt ? 'unknown' : receipt.revision === h.revision ? 'current' : 'stale',
        };
      });
      return h;
    }
    locate(root, s);
    switch (action) {
      case 'refresh':
        result = { root };
        break;
      case 'work':
        addWork(s, input.work, input.title, input.group);
        newIds.push(input.work);
        result = { work: input.work, note: s.works.at(-1).note };
        break;
      case 'connect':
      case 'disconnect': {
        const { plan: p, c } = link(d, root, s, input, action === 'disconnect');
        result = { connection: c, link: p.summary };
        plan = p;
        break;
      }
      case 'route': {
        const id = workBy(s, input.work).id,
          c = connection(s, input.to);
        if (input.to === null) delete s.routes[id];
        else if (c?.roles.includes('notify') && c.works.includes(id)) s.routes[id] = c.id;
        else throw Error('Select an enrolled notification connection.');
        result = { work: id, sender: s.routes[id] ?? null, queue: configureQueue(s, c, input) };
        review = result;
        break;
      }
      case 'sync':
        result = syncQueue(d.home, s, input);
        break;
      case 'claim':
      case 'delivered':
      case 'release':
        result = dispatch(s, action, input);
        break;
      case 'ack': {
        if (!input.by || operate(s, 'context', input).revision !== input.revision)
          throw Error('Fetch the latest context before acknowledging.');
        s.receipts = s.receipts.filter((r) => r.by !== input.by || r.work !== input.work);
        s.receipts.push({ by: input.by, generation: input.generation, work: input.work, revision: input.revision });
        result = { received: input.revision };
        break;
      }
      case 'trust':
      case 'observe':
        result = observation(s, action, input);
        break;
      case 'capture':
        result = capture(root, s, input, writes);
        break;
      case 'triage':
        result = triage(root, s, input);
        review = result.review;
        break;
      case 'update':
        result = previewUpdate(root, s, input, writes);
        review = result;
        break;
      case 'import':
        result = previewImport(root, s, input, writes, newIds);
        break;
      case 'organize':
        result = organize(root, s, input, newIds);
        review = result;
        break;
      case 'assign':
        result = assign(s, input);
        break;
      case 'publish':
        result = publish(root, s, input);
        break;
      case 'legacy':
        result = previous(root, s, input, action);
        break;
      case 'reuse':
        result = operate(s, 'propose', previous(root, s, input, action));
        break;
      case 'adopt': {
        const row = sourceProposal(root, s, input);
        result = { work: row.work, ...operate(s, 'propose', row) };
        const item = s.questions.find((q) => q.id === result.question).proposals.find((p) => p.id === result.proposal);
        const refs = (item.sources ??= []);
        const ref = { work: input.work, library: input.library, key: input.key, first: input.first, last: input.last };
        if (!refs.some((r) => digest(r) === digest(ref))) refs.push(ref);
        break;
      }
      case 'note':
        result = operate(s, 'propose', noteProposal(root, s, input));
        break;
      default:
        if (action === 'resolve') {
          const q = s.questions.find((q) => q.id === input.question && q.work === input.work);
          const selection = q?.proposals.find((p) => p.id === input.proposal);
          if (input.choice !== 'keep' && selection?.sources) {
            const scopes = input.works ?? [input.work];
            if (!Array.isArray(scopes)) throw Error('Expected a list of work scopes.');
            for (const ref of selection.sources)
              for (const target of scopes) {
                const source = sourceProposal(root, s, { ...ref, target });
                if (source.text.normalize('NFC').replace(/\r\n?/g, '\n').trim() !== selection.text)
                  throw Error('Source text changed. Create a fresh review.');
              }
          }
          review = {
            decision: q,
            choice: input.choice,
            selected: q?.proposals.find((p) => p.id === input.proposal),
            scope: input.works ?? [input.work],
            target: input.target,
          };
        }
        if (action === 'retire') review = s.rules.find((r) => r.id === input.rule);
        if (review) review = structuredClone(review);
        if (action === 'delegate') {
          const dest = connection(s, input.to);
          if (!dest || !['installed', 'manual'].includes(linkStatus({ ...d, input: dest })))
            throw Error('Check the delegated connection.');
        }
        result = operate(s, action, input);
    }
  }
  // Confirm only deterministic inputs. Candidate IDs and timestamps are produced anew under lock.
  const needs = controlled.includes(action) || input.retain === true;
  if (needs) {
    const token = digest([
      release,
      d.home,
      root,
      action,
      input,
      old?.stamp,
      expected,
      rt?.digest,
      plan?.summary,
      review,
      action === 'import' ? result.fingerprint : null,
      action === 'import' ? result.plan : null,
      ['publish', 'trust', 'legacy'].includes(action) ? result : null,
    ]);
    if (!confirm) return { preview: true, action, confirm: token, details: review ?? result };
    if (confirm !== token) throw Error('Preview changed. Review the current plan again.');
  }
  rt?.apply();
  s.sequence++;
  const warnings = buildPages(s, root, writes, newIds);
  persist(d, root, s, writes, plan?.apply, expected);
  return { ...result, ...(warnings.length ? { warnings } : {}), version: release };
}

export function command(home, action, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Expected one JSON object.');
  const d = disk(home);
  if (['start', 'restore', 'upgrade'].includes(action) && (input.by !== undefined || input.generation !== undefined))
    throw Error('Local owner required.');
  if (action === 'upgrade') return input.confirm
    ? locked(d, () => prepareUpgrade(d, input))
    : prepareUpgrade(d, input);
  if (
    ['context', 'health', 'questions', 'status', 'sources', 'audit', 'coverage', 'weekly'].includes(action) ||
    (controlled.includes(action) && !input.confirm)
  )
    return execute(d, action, input);
  return locked(d, () => execute(d, action, input));
}

export function hook(home, id, generation, event) {
  const d = disk(home),
    data = current(d);
  if (!data) return {};
  const c = connection(data.state, id);
  if (!c || c.generation !== generation || c.delivery !== 'hook') return {};
  const work = hookWork({ ...d, input: c, event });
  if (!work) return {};
  const ctx = command(home, 'context', { by: id, generation, work });
  const header = 'Tactpin · ' + work + ' · ' + ctx.revision + '\nLocal guidance never grants action permissions.\n';
  const text = header + ctx.text;
  // Never trade away approved instructions to make room for optional pointers.
  // The index contains scoped identifiers only. No names, raw paths or draft text.
  const keys = ctx.references.map(r => r.library + '/' + r.key).join(', ');
  const hint = keys ? '\nTactpin sources · ' + keys : '';
  const additionalContext = Buffer.byteLength(text + hint) <= 3000 ? text + hint :
    Buffer.byteLength(text) <= 3000 ? text :
    header + 'Read the full guidance before working. Fetch Tactpin context for work "' + work +
      '" via your registered connection. If unavailable, ask for the current brief.';
  return { hookSpecificOutput: { hookEventName: event.hook_event_name, additionalContext } };
}
