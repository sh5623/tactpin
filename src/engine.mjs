import { checkSession, outputPath } from './session.mjs';
import { failureBrief, readHint, offlineWarning } from './reader.mjs';
import { lint, usage, recordUsage, evaluateCases, scoreCases, setCases } from './operations.mjs';
import { projectDocuments, documentAction, documentSummary, boundRule, editable } from './documents.mjs';
import { readLive, setLive, liveSource } from './live.mjs';
import { renderBrief, setGuide } from './brief.mjs';
import { capture, weekly, triage, withCaptureLock } from './inbox.mjs';
import { prepareUpgrade } from './upgrade.mjs';
import { configureQueue, syncQueue } from './queue.mjs';
import { randomUUID } from 'node:crypto';
import { join, dirname } from 'node:path';
import { lstatSync, renameSync, rmSync } from 'node:fs';
import { validId } from './projects.mjs';
import {
  exclusive,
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
import { diagnoseLink, hookSelection, hookWork, linkStatus, planLink } from './connectors.mjs';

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
  'guide',
  'cases',
  'score',
  'make-editable',
  'promote',
  'mark',
  'revise',
  'share',
  'extend',
  'live',
  'correct',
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
function allow(d, s, action, i, origin) {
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
  if (c.delivery !== 'hook' && !['installed', 'manual'].includes(linkStatus({ ...d, input: c, work: i.work })))
    throw Error('Connection link needs review.');
  if (
    c.delivery === 'hook' &&
    hookWork({
      ...d,
      input: c,
      event: { cwd: origin?.cwd ?? process.cwd(), hook_event_name: 'SessionStart', source: 'startup' },
    }) !== i.work
  )
    throw Error('Use the registered checkout for this work.');
  if (origin?.mcp && c.delivery !== 'hook' && c.works.length !== 1)
    throw Error('Register a single work for this MCP server or bind a routed hook.');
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
    if (
      delivery !== 'hook' &&
      [i.projectWorks, i.linkedWorktrees, i.pluginRoots, i.sharedLauncher].some((v) => v !== undefined)
    )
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
      sharedLauncher: i.sharedLauncher,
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
    action === 'trust'
      ? { work, topic, file: i.file, field: i.field, unit: i.unit ?? '', ttlHours: i.ttlHours }
      : old;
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

function execute(d, action, i, origin) {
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
      s.readings = readLive(root, s);
      projectDocuments(root, s);
      if (s.projection?.issues.some((i) => i.reason === 'document-unavailable'))
        throw Error('Restore requires intact canonical documents.');
      const originals = restoreGrants(root, s);
      const active = s.projection ?? s;
      const references = active.grants.map((g) =>
        g.currentPassages
          ? { ...g, passages: g.currentPassages, text: g.currentPassages.join('\n\n…\n\n') }
          : originals.find((o) => o.library === g.library && o.key === g.key && o.work === g.work),
      );
      result.grants = references.length;
      review = {
        documents: documentSummary(s),
        ...result,
        active: active.rules.filter((r) => r.active),
        references,
        guides: s.guides,
        liveBindings: s.live,
        readings: s.readings,
      };
    } else {
      if (stat(root) || !stat(dirname(root))?.isDirectory())
        throw Error('Choose an unused folder under an existing directory.');
      const lang = input.lang ?? 'en';
      if (!['ko', 'en'].includes(lang)) throw Error('Use ko or en.');
      s = {
        schema: 10,
        documents: [],
        guides: [],
        live: [],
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
    allow(d, s, action, input, origin);
    if (action !== 'capture') s.readings = readLive(root, s, input.by ? input.work : undefined);
    if (action !== 'capture') projectDocuments(root, s);
    if (action === 'lint') return lint(root, s, input, execute(d, 'weekly', input));
    if (action === 'usage') return usage(d, s, input);
    if (action === 'eval') return evaluateCases(s, input);
    if (action === 'documents') return documentSummary(s, input);
    if (action === 'session') {
      const c = connection(s, input.id);
      if (!c || c.delivery !== 'hook' || !c.works.includes(input.work))
        throw Error('Choose a hook and its registered work.');
      return checkSession(d, c, input.work, input.cwd, input.session, {
        ...workContext(s, input.work),
        lang: s.lang,
      });
    }
    if (action === 'probe') {
      const c = connection(s, input.id);
      if (!c || c.delivery !== 'hook') throw Error('Select a registered hook by ID.');
      const diagnostic = diagnoseLink({ ...d, input: c, cwd: input.cwd });
      return {
        id: c.id,
        ...diagnostic,
        works: c.works.map((work) => {
          const ctx = workContext(s, work);
          return {
            work,
            revision: ctx.revision,
            brief: renderBrief(ctx, s.lang, readHint(c, ctx)).diagnostics,
            lastOutput: latestOutput(d, c, work, input.cwd),
            acknowledged: s.receipts.some(
              (r) =>
                r.by === c.id && r.generation === c.generation && r.work === work && r.revision === ctx.revision,
            ),
          };
        }),
      };
    }
    if (action === 'status') {
      return {
        version: release,
        runtime: d.runtime,
        root,
        works: s.works,
        live: s.readings.map(({ text, checks, ...scope }) => scope),
        guides: s.guides.map((g) => ({
          work: g.work,
          items: g.items.length,
          conditions: g.required.length + g.requiredRules.length,
        })),
        connections: s.connections.map((c) => ({ ...c, status: linkStatus({ ...d, input: c }) })),
        documents: s.documents.length,
        libraries: s.libraries.map((l) => ({ id: l.id, work: l.work, files: l.files.length })),
        routes: s.routes,
        sequence: s.sequence,
      };
    }
    if (action === 'weekly') {
      const report = weekly(root, s, input);
      for (const r of s.readings.filter((r) => (!input.work || r.work === input.work) && r.unavailable))
        report.issues.push({ work: r.work, reason: 'unavailable-live-block', id: r.id });
      for (const c of s.connections.filter(
        (c) => c.delivery === 'hook' && (!input.work || c.works.includes(input.work)),
      )) {
        const { routes } = diagnoseLink({ ...d, input: c, work: input.work });
        for (const route of routes.filter((r) => r.status !== 'installed'))
          report.issues.unshift({
            work: route.work,
            connection: c.id,
            reason: route.reason ?? 'route-unavailable',
          });
      }
      for (const g of s.guides.filter((g) => !input.work || input.work === g.work)) {
        const { guide } = workContext(s, g.work);
        if (guide?.blocked || guide?.missingItems)
          report.issues.push({
            work: g.work,
            reason: 'guide-needs-review',
            missingItems: guide.missingItems,
            missingRules: guide.missingRules,
          });
      }
      for (const issue of s.projection?.issues ?? [])
        if (!input.work || issue.works.includes(input.work)) report.issues.unshift(issue);
      return report;
    }
    if (action === 'history') return previous(root, s, input, action);
    if (action === 'sources')
      return input.library === '@live' ? liveSource(s, input) : sources(root, s.projection ?? s, input);
    if (action === 'coverage') return coverage(root, s, input);
    if (action === 'audit') return audit(root, s, input);
    if (action === 'context') return workContext(s, input.work);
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
          link: linkStatus({ ...d, input: c, work: input.work }),
          ...(c.delivery === 'hook' ? { lastOutput: latestOutput(d, c, input.work) } : {}),
          received: !receipt ? 'unknown' : receipt.revision === h.revision ? 'current' : 'stale',
        };
      });
      return h;
    }
    if (action !== 'capture') {
      locate(root, s);
      if (s.live.length) s.readings = readLive(root, s);
    }
    switch (action) {
      case 'cases':
        review = result = setCases(s, input);
        break;
      case 'score':
        ({ result, review } = scoreCases(s, input));
        break;
      case 'make-editable':
      case 'promote':
      case 'mark':
      case 'revise':
      case 'extend':
      case 'share':
        review = result = documentAction(root, s, action, input, writes);
        break;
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
        s.receipts.push({
          by: input.by,
          generation: input.generation,
          work: input.work,
          revision: input.revision,
        });
        result = { received: input.revision };
        break;
      }
      case 'trust':
      case 'observe':
        result = observation(s, action, input);
        break;
      case 'guide':
        if (s.projection) {
          s.guides ??= [];
          const view = { ...s, grants: s.projection.grants, rules: s.projection.rules };
          review = result = setGuide(view, input);
        } else review = result = setGuide(s, input);
        break;
      case 'live':
        review = result = setLive(root, s, input, writes);
        if (writes.length) {
          // Include the previewed contents when updating generated indices.
          s.readings = readLive(root, s).filter((x) => x.work !== input.work || x.id !== input.id);
          s.readings.push(result.selected);
        } else s.readings = readLive(root, s);
        break;
      case 'correct': {
        const { work, topic, text, checks } = input;
        if (typeof topic !== 'string' || topic !== topic.trim().normalize().replace(/\s+/gu, ' '))
          throw Error('Use the exact visible topic without extra spaces.');
        if (Object.keys(input).some((k) => !['work', 'topic', 'text', 'checks'].includes(k)))
          throw Error('An owner correction applies only to this exact work and phrase.');
        if (s.questions.some((q) => q.work === work && q.status === 'open' && q.topic === topic))
          throw Error('Resolve the existing question before a direct correction.');
        const proposal = operate(s, 'propose', { work, topic, text, checks, source: 'Direct owner correction' });
        const current = s.rules.find((r) => r.id === proposal.rule);
        if (current && boundRule(s, current.id)) throw Error('Edit the canonical document or use revise.');
        if (current && (current.works.length !== 1 || (current.checks && !checks)))
          throw Error('Review shared decisions and existing checks explicitly.');
        if (s.questions.find((q) => q.id === proposal.question)?.proposals.length !== 1)
          throw Error('Use resolve to review this question.');
        review = {
          work,
          topic,
          text,
          checks,
          previous: current?.text ?? null,
          priorRevision: current?.revision ?? 0,
        };
        result = operate(s, 'resolve', {
          work,
          question: proposal.question,
          proposal: proposal.proposal,
          choice: 'always',
        });
        break;
      }
      case 'capture':
        result = capture(root, s, input, writes);
        if (result.duplicate) return { ...result, version: release };
        break;
      case 'triage':
        result = triage(root, s, input);
        review = result.review;
        break;
      case 'update':
        if (editable(s, input.library))
          throw Error('This library is maintained locally. Edit its canonical notes instead.');
        result = previewUpdate(root, s, input, writes);
        review = result;
        break;
      case 'import':
        result = previewImport(root, s, input, writes, newIds);
        break;
      case 'organize':
        if (editable(s, input.library)) throw Error('Use share on a canonical section.');
        result = organize(root, s, input, newIds);
        review = result;
        break;
      case 'assign':
        if (editable(s, input.library)) throw Error('Use share on a canonical section.');
        result = assign(s, input);
        break;
      case 'publish':
        if (editable(s, input.library, input.key)) throw Error('Use share on a canonical section.');
        result = publish(root, s, input);
        break;
      case 'legacy':
        result = previous(root, s, input, action);
        break;
      case 'reuse':
        result = operate(s, 'propose', previous(root, s, input, action));
        break;
      case 'adopt': {
        if (editable(s, input.library, input.key)) throw Error('Choose the canonical section instead.');
        const row = sourceProposal(root, s, input);
        result = { work: row.work, ...operate(s, 'propose', row) };
        const item = s.questions
          .find((q) => q.id === result.question)
          .proposals.find((p) => p.id === result.proposal);
        const refs = (item.sources ??= []);
        const ref = {
          work: input.work,
          library: input.library,
          key: input.key,
          first: input.first,
          last: input.last,
        };
        if (!refs.some((r) => digest(r) === digest(ref))) refs.push(ref);
        break;
      }
      case 'note': {
        const row = noteProposal(root, s, input);
        result = operate(s, 'propose', row);
        const proposal = s.questions
          .find((q) => q.id === result.question)
          .proposals.find((p) => p.id === result.proposal);
        proposal.noteBinding = { work: input.work, first: input.first, last: input.last };
        break;
      }
      default:
        if (action === 'resolve') {
          const q = s.questions.find((q) => q.id === input.question && q.work === input.work);
          if (input.choice === 'always' && q && boundRule(s, q.rule))
            throw Error('Use revise to update a canonical rule.');
          const selection = q?.proposals.find((p) => p.id === input.proposal);
          if (input.choice !== 'keep' && selection?.noteBinding) {
            if (input.works && input.works.some((w) => w !== selection.noteBinding.work))
              throw Error(
                'A work note is scoped to the originating work. Review a separate decision for other works.',
              );
            const latest = noteProposal(root, s, selection.noteBinding);
            if (latest.text.normalize().replace(/\r\n?/g, '\n').trim() !== selection.text)
              throw Error('Work note changed. Create a fresh proposal.');
          }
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
        if (action === 'retire') {
          if (boundRule(s, input.rule) && input.restore !== undefined)
            throw Error('Use revise to restore a canonical instruction.');
          review =
            (s.projection ?? s).rules.find((r) => r.id === input.rule) ?? s.rules.find((r) => r.id === input.rule);
        }
        if (review) review = structuredClone(review);
        if (action === 'delegate') {
          const dest = connection(s, input.to);
          if (input.session !== undefined || input.cwd !== undefined) {
            if (dest?.delivery !== 'hook' || !dest.works.includes(input.work))
              throw Error('Choose a hook and its registered work.');
            const receipt = checkSession(d, dest, input.work, input.cwd, input.session, {
              ...workContext(s, input.work),
              lang: s.lang,
            });
            if (!receipt.ok) throw Error('Check the target session before delegation. ' + receipt.reason);
          }
          if (!dest || !['installed', 'manual'].includes(linkStatus({ ...d, input: dest, work: input.work })))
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
  if (action !== 'capture') projectDocuments(root, s, writes);
  const warnings = action === 'capture' ? [] : buildPages(s, root, writes, newIds);
  persist(d, root, s, writes, plan?.apply, expected, action === 'capture');
  return { ...result, ...(warnings.length ? { warnings } : {}), version: release };
}

export function readerLookup(home, action, auth) {
  if (!auth.by || !auth.generation || !['context', 'sources'].includes(action))
    throw Error('Invalid reader request.');
  return execute(disk(home), action, auth);
}

export function command(home, action, input) {
  return invoke(home, action, input);
}
export function mcpCall(home, id, generation, action, args) {
  return invoke(home, action, { ...args, by: id, generation }, { mcp: true, cwd: process.cwd() });
}
function invoke(home, action, input, origin) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Expected one JSON object.');
  const d = disk(home);
  if (
    ['start', 'restore', 'upgrade'].includes(action) &&
    (input.by !== undefined || input.generation !== undefined)
  )
    throw Error('Local owner required.');
  if (action === 'capture') return withCaptureLock(d, () => execute(d, action, input, origin));
  if (action === 'upgrade')
    return input.confirm ? locked(d, () => prepareUpgrade(d, input)) : prepareUpgrade(d, input);
  const finish = (value) => {
    if (
      !value.preview &&
      ['context', 'sources', 'ack', 'delegate', 'verify'].includes(action) &&
      (action !== 'sources' || value.pages?.length)
    )
      recordUsage(d, action, input.work);
    return value;
  };
  if (
    [
      'context',
      'health',
      'questions',
      'status',
      'sources',
      'audit',
      'coverage',
      'weekly',
      'probe',
      'session',
      'lint',
      'usage',
      'eval',
      'documents',
    ].includes(action) ||
    (controlled.includes(action) && !input.confirm)
  )
    return finish(execute(d, action, input, origin));
  return finish(locked(d, () => execute(d, action, input, origin)));
}

export function hook(home, id, generation, event) {
  const d = disk(home);
  let data;
  try {
    data = current(d);
  } catch {
    return offlineWarning(d, id, generation, event);
  }
  if (!data) return {};
  const c = connection(data.state, id);
  if (!c || c.generation !== generation || c.delivery !== 'hook') return {};
  const route = hookSelection({ ...d, input: c, event });
  if (!route) return {};
  if (route.reason) return failureBrief(event, route.reason, data.state.lang);
  const work = route.work;
  let ctx, additionalContext, diagnostics;
  try {
    ctx = execute(d, 'context', { by: id, generation, work }, { cwd: event.cwd });
    ({ text: additionalContext, diagnostics } = renderBrief(ctx, data.state.lang, readHint(c, ctx)));
  } catch {
    return failureBrief(event, 'context-unavailable', data.state.lang);
  }
  recordUsage(d, 'hook', work);
  const receipt = {
    work,
    revision: ctx.revision,
    at: new Date().toISOString(),
    event: event.hook_event_name,
    bytes: diagnostics.bytes,
    checkout: digest(event.cwd),
    session: event.session_id ? digest(event.session_id) : null,
  };
  try {
    // Only retain the most recent emitted revision, never the prompt or file paths.
    const path = outputPath(d, c, work);
    const tmp = path + '.' + randomUUID();
    try {
      exclusive(tmp, JSON.stringify(receipt));
      renameSync(tmp, path);
    } finally {
      rmSync(tmp, { force: true });
    }
  } catch {
    /* Failure to record diagnostics must not discard guidance. */
  }
  return { hookSpecificOutput: { hookEventName: event.hook_event_name, additionalContext } };
}
function latestOutput(d, c, work, cwd) {
  try {
    const record = JSON.parse(read(outputPath(d, c, work), 4096));
    return !cwd || digest(cwd) === record.checkout ? record : null;
  } catch {
    return null;
  }
}
function workContext(s, work) {
  const ctx = operate(s, 'context', { work });
  return {
    ...ctx,
    references: (s.projection ?? s).grants
      .filter((g) => g.work === work)
      .map((g) => ({
        library: g.library,
        key: g.key,
        hash: g.deliveryHash ?? g.hash,
        passages: g.currentPassages?.length ?? g.ranges?.length ?? 1,
      })),
  };
}
