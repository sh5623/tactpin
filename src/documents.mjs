// An imported library may be adopted once. Originals remain immutable recovery
// evidence. Bindings point to one editable block regardless of recipient count.
import { join, relative, dirname } from 'node:path';
import { read, inside, stat, sha, digest } from './vault.mjs';
import { checkPreference } from './projects.mjs';
import { secretsIn } from './transfer.mjs';
import { isRetired } from './retirement.mjs';
import { validateChecks } from './evaluate.mjs';
import { restoreGrants, reviewedExcerpt, machine, sourcedProposals } from './library.mjs';
import { operate } from './loop.mjs';

const visible = (f) =>
  ['reference', 'decision', 'procedure'].includes(f.mode) && !f.pendingReview && !f.priorHolds?.length;
const sectionTag = /<!--\s*\/?tp-section\b/i;
const start = (id) => '<!-- tp-section ' + id + ' -->';
const end = (id) => '<!-- /tp-section ' + id + ' -->';
const list = (s) => s.documents ?? [];
export const editable = (s, library, key) =>
  list(s).some((d) => d.library === library && (key === undefined || d.key === key));
export const boundRule = (s, id) => list(s).some((d) => d.sections.some((b) => b.rules.includes(id)));
const unique = (rows) => [...new Set(rows)];
const safeText = (value) => {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value) ||
    sectionTag.test(value) ||
    machine(value) ||
    Buffer.byteLength(value) > 3200 ||
    secretsIn(value.split('\n')).length ||
    /(?:^|[\s"'(])(?:\/(?:Users|home)\/|[a-z]:\\Users\\)/im.test(value)
  )
    throw Error('Review an empty, oversized or private selection.');
  checkPreference(value);
  return value;
};
const normalize = (text) => text.normalize().replace(/\r\n?/g, '\n').trim();

function readDoc(root, doc, writes = []) {
  const path = inside(root, doc.page);
  const staged = writes.find((w) => w.key === doc.page);
  if (staged) return staged.body;
  const st = stat(path);
  const body = read(path, 2 * 1024 * 1024);
  const now = stat(path);
  if (st.ino !== now.ino || st.mtimeMs !== now.mtimeMs || st.size !== now.size || body.includes('\ufffd'))
    throw Error('Document changed during read.');
  return body;
}

// Ignore marker lines when checking retirement context. Duplicate, unbalanced
// or reordered markers must never widen an existing selection.
function parse(doc, body) {
  const lines = body.split('\n'),
    plain = [],
    sections = new Map();
  let opened,
    cursor = 0;
  for (const [i, raw] of lines.entries()) {
    const line = raw.replace(/\r$/, '');
    if (!sectionTag.test(line)) {
      plain.push(raw);
      continue;
    }
    const expected = doc.sections[cursor];
    if (!expected) throw Error('Unknown section marker.');
    if (!opened && line === start(expected.id)) {
      opened = { index: i, first: plain.length + 1 };
    } else if (opened && line === end(expected.id)) {
      const text = lines.slice(opened.index + 1, i).join('\n');
      sections.set(expected.id, { ...opened, close: i, last: plain.length, text });
      opened = null;
      cursor++;
    } else throw Error('Broken or reordered section marker.');
  }
  if (opened || cursor !== doc.sections.length) throw Error('Missing section marker.');
  const raw = plain.join('\n');
  for (const value of sections.values()) {
    try {
      safeText(value.text);
      if (isRetired(raw, value.first, value.last)) value.problem = 'retired-section';
    } catch {
      value.problem = 'invalid-section';
    }
  }
  return { raw, lines, sections };
}

// Wiki paths used to start at the imported library's root. Keep approved
// text byte-for-byte and qualify navigation elsewhere for the new vault root.
function qualifyLinks(lib, lines, sections) {
  const targets = new Map(
    lib.files.map((f) => [
      f.path.replace(/\.md$/i, ''),
      (visible(f) ? join('Shared', lib.id, relative(dirname(lib.index), f.page)) : f.page).replace(/\.md$/i, ''),
    ]),
  );
  let fence;
  let changes = 0;
  for (const [index, line] of lines.entries()) {
    const delimiter = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (delimiter) {
      if (!fence) fence = delimiter;
      else if (delimiter.startsWith(fence) && !line.trim().slice(delimiter.length)) fence = null;
      continue;
    }
    if (fence || line.includes('<!--') || sections.some((b) => b.first <= index + 1 && b.last >= index + 1))
      continue;
    lines[index] = line
      .split(/(`+[^`]*`+)/g)
      .map((part, n) =>
        n % 2
          ? part
          : part.replace(/(?<![!\\])\[\[([^\]|#^]+)([^\]]*)\]\]/g, (full, path, suffix) => {
              const target = targets.get(path.replace(/\.md$/i, ''));
              if (!path.includes('/') || !target || /[\[\]|#^]/.test(target)) return full;
              changes++;
              return '[[' + target + suffix + ']]';
            }),
      )
      .join('');
  }
  return changes;
}
function makeEditable(root, s, lib, i, writes, candidate) {
  if (!candidate && editable(s, lib.id)) throw Error('Library already has canonical documents.');
  if (!lib.organized || lib.files.some((f) => !f.mode || f.pendingReview))
    throw Error('Classify every source and finish pending reviews first.');
  if (i.rulePolicy !== undefined && !['review', 'trusted'].includes(i.rulePolicy))
    throw Error('Choose review or trusted for future rule edits.');
  const policy = candidate ? list(s).find((d) => d.library === lib.id).policy : (i.rulePolicy ?? 'review');
  const grants = restoreGrants(root, s).filter((g) => g.library === lib.id);
  const documents = [],
    protectedPages = [];
  const scopes = new Map();
  for (const rule of s.rules.filter((r) => r.active)) {
    const p = s.questions.find((q) => q.id === rule.question)?.proposals.find((p) => p.id === rule.proposal);
    const refs = p?.sources?.filter((row) => row.library === lib.id) ?? [];
    if (!refs.length) continue;
    if (p.sources.length !== 1)
      throw Error('Reconcile a decision with multiple source locations before adoption.');
    const group = scopes.get(refs[0].key) ?? [];
    group.push({ ...refs[0], rule });
    scopes.set(refs[0].key, group);
  }
  if (
    s.questions.some(
      (q) => q.status === 'open' && q.proposals.some((p) => p.sources?.some((x) => x.library === lib.id)),
    ) ||
    s.exceptions.some(
      (e) =>
        !e.usedBy &&
        s.questions
          .find((q) => q.id === e.question)
          ?.proposals.find((p) => p.id === e.proposal)
          ?.sources?.some((x) => x.library === lib.id),
    )
  )
    throw Error('Finish open source decisions or one-time exceptions first.');
  for (const f of candidate ? [candidate] : lib.files) {
    if (!visible(f)) {
      protectedPages.push(f.key);
      continue;
    }
    const raw = read(inside(root, f.page));
    if (sha(raw) !== f.hash || sectionTag.test(raw))
      throw Error('Check source integrity or existing section markers.');
    const lines = raw.split('\n'),
      blocks = new Map();
    const choose = (range, expected, instruction = false) => {
      const { first, last } = range;
      const text = lines.slice(first - 1, last).join('\n');
      if (
        !Number.isInteger(first) ||
        !Number.isInteger(last) ||
        first < 1 ||
        last < first ||
        last > lines.length ||
        (instruction ? normalize(text) !== expected : text !== expected)
      )
        throw Error('Review masked or changed text before adoption.');
      safeText(text);
      if (isRetired(raw, first, last)) throw Error('Retire or review a deprecated passage before adoption.');
      const id = 's-' + digest([lib.id, f.key, first, last, f.hash]).slice(0, 16);
      if (!blocks.has(id)) blocks.set(id, { id, first, last, approved: text, refs: [], rules: [], history: [] });
      return blocks.get(id);
    };
    for (const grant of grants.filter((g) => g.key === f.key))
      grant.ranges.forEach((range, n) => choose(range, grant.passages[n]).refs.push(grant.work));
    for (const row of scopes.get(f.key) ?? []) choose(row, row.rule.text, true).rules.push(row.rule.id);
    const sections = [...blocks.values()].sort((a, b) => a.first - b.first);
    for (let n = 1; n < sections.length; n++)
      if (sections[n].first <= sections[n - 1].last)
        throw Error('Resolve partially overlapping selections before adoption.');
    const folder = join('Shared', lib.id);
    const rel = relative(dirname(lib.index), f.page);
    if (!rel || rel.startsWith('../')) throw Error('Unexpected archive location.');
    const page = join(folder, rel);
    if (stat(inside(root, page)) || writes.some((w) => w.key === page))
      throw Error('Choose an unused editable library location.');
    const links = qualifyLinks(lib, lines, sections);
    const doc = {
      library: lib.id,
      key: f.key,
      original: f.path,
      page,
      policy,
      sections,
      links,
      initial: sha(lines.join('\n')),
    };
    for (const part of [...sections].reverse()) {
      lines.splice(part.last, 0, end(part.id));
      lines.splice(part.first - 1, 0, start(part.id));
    }
    const body = lines.join('\n');
    if (Buffer.byteLength(body) > 2 * 1024 * 1024) throw Error('Editable document too large.');
    parse(doc, body);
    writes.push({ key: page, body, old: null });
    documents.push(doc);
  }
  if (!documents.length) throw Error('No reviewed documents are eligible for authoring.');
  const imported = sourcedProposals(s, lib.id, new Set(lib.files.map((f) => f.key)));
  for (const rule of s.rules)
    for (const old of rule.history) if (imported.has(old.proposal)) old.sourceStale = true;
  s.documents.push(...documents);
  return {
    library: lib.id,
    rulePolicy: policy,
    protectedPages,
    documents: documents.map((d) => ({
      page: d.page,
      key: d.key,
      qualifiedLinks: d.links,
      sections: d.sections.map((b) => ({
        id: b.id,
        text: b.approved,
        references: b.refs,
        decisions: b.rules.map((id) => {
          const rule = s.rules.find((r) => r.id === id);
          return { id, topic: rule.topic, works: rule.works };
        }),
      })),
    })),
    scope:
      policy === 'trusted'
        ? 'Future changes to selected instructions apply to every listed work.'
        : 'New wording of an instruction requires review.',
  };
}

// Build a transient view for each read. Never persist unapproved drafts or
// replace the historical archive with today's Markdown.
export function projectDocuments(root, s, writes = []) {
  if (!list(s).length) return;
  const effective = new Map(s.rules.map((r) => [r.id, r]));
  const grants = s.grants.filter((g) => !editable(s, g.library, g.key));
  const issues = [],
    status = [],
    bodies = new Map(),
    blocked = new Set();
  for (const doc of s.documents) {
    let parsed, problem;
    try {
      parsed = parse(doc, readDoc(root, doc, writes));
      bodies.set(doc.page, parsed.raw);
    } catch {
      problem = 'document-unavailable';
    }
    const byWork = new Map();
    for (const b of doc.sections) {
      const field = parsed?.sections.get(b.id);
      const rules = b.rules.map((id) => s.rules.find((r) => r.id === id)).filter((r) => r?.active);
      const works = unique([...b.refs, ...rules.flatMap((r) => r.works)]);
      const changed = !!field && field.text !== b.approved;
      const reason =
        problem || field?.problem || (changed && rules.length && doc.policy !== 'trusted' ? 'rule-review' : null);
      if (reason) issues.push({ library: doc.library, key: doc.key, section: b.id, reason, works });
      status.push({
        library: doc.library,
        key: doc.key,
        section: b.id,
        changed,
        reason,
        works,
        refs: b.refs,
        rules: b.rules,
        currentHash: field && sha(field.text),
      });
      for (const r of rules) {
        if (reason) {
          effective.delete(r.id);
          for (const work of r.works) blocked.add(work);
        } else {
          const text = normalize(field.text);
          // Literal checks approved for different wording can give a false
          // verdict. A new owner review can bind new checks to this wording.
          effective.set(r.id, { ...r, text, checks: text === r.text ? r.checks : null });
          if (text !== r.text && r.checks)
            issues.push({
              library: doc.library,
              key: doc.key,
              section: b.id,
              reason: 'review-checks',
              works: r.works,
            });
        }
      }
      for (const work of b.refs) {
        const row = byWork.get(work) ?? { parts: [], blocked: false };
        if (reason) row.blocked = true;
        else row.parts.push(field.text);
        byWork.set(work, row);
      }
    }
    if (problem && !doc.sections.length)
      issues.push({ library: doc.library, key: doc.key, reason: problem, works: [] });
    for (const [work, row] of byWork) {
      if (row.blocked) continue;
      grants.push({
        work,
        library: doc.library,
        key: doc.key,
        hash: digest(row.parts),
        currentPassages: row.parts,
      });
    }
  }
  Object.defineProperty(s, 'projection', {
    configurable: true,
    enumerable: false,
    value: {
      ...s,
      rules: [...effective.values()],
      grants,
      blocked,
      issues,
      status,
      bodies,
    },
  });
}

export function documentSummary(s, input = {}) {
  const docs = list(s).filter(
    (d) => (!input.library || d.library === input.library) && (!input.key || d.key === input.key),
  );
  return {
    documents: docs.map((d) => ({
      library: d.library,
      key: d.key,
      original: d.original,
      page: d.page,
      rulePolicy: d.policy,
      sections: (s.projection?.status ?? []).filter((x) => x.library === d.library && x.key === d.key),
      hash: s.projection?.bodies.has(d.page) ? sha(s.projection.bodies.get(d.page)) : null,
    })),
    issues: (s.projection?.issues ?? []).filter((r) =>
      docs.some((d) => d.key === r.key && d.library === r.library),
    ),
  };
}

function extend(s, lib, i) {
  const f = lib.files.find((f) => f.key === i.key);
  if (!f || !visible(f) || !s.works.some((w) => w.id === i.target) || f.target === i.target)
    throw Error('Choose a reviewed page and a different work.');
  if (i.remove !== undefined && typeof i.remove !== 'boolean') throw Error('Set remove to a boolean.');
  const previous = [...f.related];
  if (i.remove === true) {
    if (
      s.grants.some((g) => g.library === lib.id && g.key === f.key && g.work === i.target) ||
      list(s).some(
        (d) =>
          d.key === f.key &&
          d.library === lib.id &&
          d.sections.some(
            (b) =>
              b.refs.includes(i.target) ||
              s.rules.some((r) => r.active && b.rules.includes(r.id) && r.works.includes(i.target)),
          ),
      ) ||
      s.rules.some(
        (r) =>
          r.active &&
          r.works.includes(i.target) &&
          s.questions
            .find((q) => q.id === r.question)
            ?.proposals.find((p) => p.id === r.proposal)
            ?.sources?.some((x) => x.library === lib.id && x.key === i.key),
      )
    )
      throw Error('Withdraw the corresponding selections first.');
    f.related = f.related.filter((id) => id !== i.target);
  } else f.related = unique([...previous, i.target]);
  return { library: lib.id, key: f.key, previous, related: f.related, target: i.target, grantsAdded: 0 };
}
// Only a local owner may select fresh material. Use the marker-free line
// numbers shown by owner sources. Recheck the entire page on confirmation.
function mark(root, s, doc, source, i, writes) {
  const { first, last, target, mode, topic } = i;
  if (
    !doc ||
    !visible(source) ||
    !s.works.some((w) => w.id === target) ||
    !['rule', 'reference'].includes(mode) ||
    !Number.isSafeInteger(first) ||
    !Number.isSafeInteger(last) ||
    first < 1 ||
    last < first ||
    (mode === 'reference' && topic !== undefined)
  )
    throw Error('Choose a reviewed document, a range, one work and a mode.');
  const original = readDoc(root, doc),
    parsed = parse(doc, original);
  const plain = parsed.raw.split('\n');
  if (last > plain.length) throw Error('Range outside document.');
  if (
    sha(parsed.raw) !== (doc.initial ?? source.hash) &&
    (source.holds.length || source.reviews.some((r) => ['segment', 'hold'].includes(r.action)))
  )
    throw Error('Line-based holds on an edited document require a separate reviewed summary.');
  const text = safeText(
    reviewedExcerpt(
      parsed.raw,
      { ...source, related: unique([...source.related, target]) },
      { first, last },
      target,
    ),
  );
  if (text !== plain.slice(first - 1, last).join('\n') || isRetired(parsed.raw, first, last))
    throw Error('Review masked or retired text.');
  let index = 0;
  for (const field of parsed.sections.values()) {
    if (field.problem) throw Error('Fix invalid or retired sections first.');
    if (first <= field.last && last >= field.first)
      throw Error('Use share for an existing section or choose a separate passage.');
    if (field.last < first) index++;
  }
  const id = 's-' + digest([doc.library, doc.key, first, last, sha(original)]).slice(0, 16);
  const b = { id, first, last, approved: text, refs: [], rules: [], history: [] };
  if (mode === 'rule') {
    if (
      typeof topic !== 'string' ||
      topic !== topic.trim().normalize().replace(/\s+/gu, ' ') ||
      s.questions.some((q) => q.status === 'open' && q.work === target && q.topic === topic)
    )
      throw Error('Choose a new topic with no open question.');
    const p = operate(s, 'propose', {
      work: target,
      topic,
      text,
      source: doc.library + '/' + doc.key + '#' + id,
      base: 0,
    });
    operate(s, 'resolve', { work: target, choice: 'always', question: p.question, proposal: p.proposal });
    b.rules.push(p.rule);
  } else b.refs.push(target);
  if (source.target !== target) source.related = unique([...source.related, target]);
  doc.sections.splice(index, 0, b);
  const lines = parsed.lines;
  lines.splice(last + index * 2, 0, end(id));
  lines.splice(first - 1 + index * 2, 0, start(id));
  const body = lines.join('\n');
  if (Buffer.byteLength(body) > 2 * 1024 * 1024 || parse(doc, body).sections.get(id)?.problem)
    throw Error('Invalid selection or oversized document.');
  writes.push({ key: doc.page, body, old: original });
  return { page: doc.page, section: id, hash: sha(original), target, mode, topic, text, rulePolicy: doc.policy };
}

export function documentAction(root, s, action, i, writes) {
  const lib = s.libraries.find((l) => l.id === i.library && l.work === i.work);
  if (!lib) throw Error('Choose a library and its owning work.');
  if (action === 'make-editable') return makeEditable(root, s, lib, i, writes);
  if (action === 'extend') return extend(s, lib, i);
  if (action === 'promote') {
    const f = lib.files.find((f) => f.key === i.key);
    if (
      !editable(s, i.library) ||
      !f ||
      f.mode !== 'candidate' ||
      f.pendingReview ||
      f.priorHolds?.length ||
      f.holds?.length ||
      f.reviews?.some((r) => r.action === 'hold') ||
      typeof i.reason !== 'string' ||
      !i.reason.trim() ||
      i.reason.length > 650 ||
      /[\x00-\x1f]/.test(i.reason) ||
      i.rulePolicy !== undefined
    )
      throw Error('Choose a candidate without holds and explain the review.');
    f.mode = 'reference';
    f.reason = i.reason.trim();
    return {
      ...makeEditable(root, s, lib, i, writes, f),
      hash: f.hash,
      path: f.path,
      reason: f.reason,
      target: f.target,
      grantsAdded: 0,
    };
  }
  const doc = s.documents.find((d) => d.library === i.library && d.key === i.key);
  if (action === 'mark')
    return mark(
      root,
      s,
      doc,
      lib.files.find((f) => f.key === i.key),
      i,
      writes,
    );
  const b = doc?.sections.find((b) => b.id === i.section);
  if (!b) throw Error('Choose a canonical section from documents.');
  const original = readDoc(root, doc),
    parsed = parse(doc, original),
    field = parsed.sections.get(b.id);
  const source = lib.files.find((f) => f.key === i.key);
  const rules = b.rules.map((id) => s.rules.find((r) => r.id === id)).filter(Boolean);
  const details = {
    library: i.library,
    key: i.key,
    section: i.section,
    page: doc.page,
    hash: sha(original),
    recipients: unique([...b.refs, ...rules.filter((r) => r.active).flatMap((r) => r.works)]),
  };
  if (action === 'share') {
    if (i.remove !== undefined && typeof i.remove !== 'boolean') throw Error('Set remove to a boolean.');
    if (!s.works.some((w) => w.id === i.target) || !['reference', 'rule'].includes(i.mode))
      throw Error('Choose a reference or rule and an existing recipient.');
    if (!i.remove && (field.problem || (field.text !== b.approved && doc.policy !== 'trusted' && rules.length)))
      throw Error('Review this selection first.');
    if (i.mode === 'rule') {
      const r = rules.find((r) => r.id === i.rule && r.active);
      if (!r) throw Error('Select an active rule for this section.');
      if (s.questions.some((q) => q.status === 'open' && q.rule === r.id))
        throw Error('Resolve the open question before changing scope.');
      if (i.remove && r.works.length === 1) throw Error('Use retire to withdraw the final decision.');
      if (
        !i.remove &&
        (s.rules.some((x) => x.id !== r.id && x.topic === r.topic && x.works.includes(i.target)) ||
          s.questions.some((q) => q.status === 'open' && q.topic === r.topic && q.work === i.target))
      )
        throw Error('The target already has a decision on this topic.');
      if (i.remove) {
        r.works = r.works.filter((work) => work !== i.target);
        s.exceptions = s.exceptions.filter((e) => e.rule !== r.id || e.work !== i.target);
      } else r.works = unique([...r.works, i.target]);
    } else {
      b.refs = i.remove ? b.refs.filter((w) => w !== i.target) : unique([...b.refs, i.target]);
      if (i.remove)
        s.grants = s.grants.filter((g) => !(g.library === i.library && g.key === i.key && g.work === i.target));
    }
    if (!i.remove && source.target !== i.target) source.related = unique([...source.related, i.target]);
    return {
      ...details,
      target: i.target,
      mode: i.mode,
      remove: !!i.remove,
      text: field.problem ? null : field.text,
    };
  }
  if (action !== 'revise') throw Error('Unknown document action.');
  const again = rules.find((r) => !r.active && r.id === i.reactivate);
  if (i.reactivate !== undefined) {
    if (
      !again ||
      again.works.some((w) => ![source.target, ...source.related].includes(w)) ||
      (again.expiry && Date.parse(again.expiry) <= Date.now())
    )
      throw Error('Choose an unexpired, retired rule with reviewed recipients.');
    details.reactivate = { rule: again.id, topic: again.topic, works: again.works };
  }
  if (s.questions.some((q) => q.status === 'open' && b.rules.includes(q.rule)))
    throw Error('Resolve the open question before revising.');
  let text = i.text;
  if (i.undo === true) {
    if (i.text !== undefined || (!b.history.length && b.approved === field.text))
      throw Error('No earlier value to restore.');
    text = b.approved !== field.text ? b.approved : b.history.at(-1);
  }
  if (text === undefined) text = field.text;
  safeText(text);
  const lines = parsed.lines;
  lines.splice(field.index + 1, field.close - field.index - 1, ...text.split('\n'));
  const body = lines.join('\n');
  if (Buffer.byteLength(body) > 2 * 1024 * 1024) throw Error('Document too large.');
  const next = parse(doc, body).sections.get(b.id);
  if (next.problem) throw Error('Resolve retirement or invalid markers before approving this section.');
  if (body !== original) writes.push({ key: doc.page, body, old: original });
  if (b.approved !== text) {
    b.history.push(b.approved);
    b.approved = text;
  }
  const touched = rules.filter((r) => r.active || r === again);
  if (i.checks !== undefined && (touched.length !== 1 || secretsIn([JSON.stringify(i.checks)]).length))
    throw Error('Select a single rule and portable checks.');
  details.decisions = touched.map((r) => {
    const checks =
      i.checks === undefined
        ? r.text === normalize(text)
          ? r.checks
          : null
        : i.checks === null
          ? null
          : validateChecks(i.checks);
    if (!r.active || r.text !== normalize(text) || digest(checks) !== digest(r.checks)) {
      r.history.push({ ...r, history: undefined, sourceStale: true });
      r.text = normalize(text);
      r.active = true;
      r.checks = checks;
      r.revision++;
      r.changedAt = new Date().toISOString();
    }
    return { rule: r.id, works: r.works, checks };
  });
  return { ...details, before: field.text, approved: text, undo: i.undo === true };
}
