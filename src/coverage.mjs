// Local owner review. Classifying a document never activates its contents.
import { checkCarried, audit, sourcedProposals } from './library.mjs';
import { addWork, workBy } from './pages.mjs';
import { digest, inside, read } from './vault.mjs';

const modes = ['reference', 'decision', 'procedure', 'case', 'candidate', 'archive', 'private'];
const actions = {
  'local-path': ['mask', 'example', 'hold'],
  'large-page': ['segment', 'hold'],
  'check-evidence': ['supported', 'hold'],
};
function note(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 650 || /[\x00-\x1f]/.test(value))
    throw Error('A concise review note is required.');
  return value.trim();
}
function bound(issue, file) {
  return digest([file.path, file.hash, issue.reason, issue.locations ?? [], issue.line, issue.other]);
}
function diagnose(root, state, input) {
  const report = audit(root, state, input);
  const ref = state.libraries.find((row) => row.id === input.library && row.work === input.work);
  return { report, ref };
}
function currentCarry(state, ref, file) {
  if (!file.carried) return null;
  const grants = file.carried.grants.filter((row) =>
    state.grants.some(
      (g) => g.library === ref.id && g.key === file.key && g.work === row.work && g.hash === row.hash,
    ),
  );
  const rules = file.carried.rules.filter((row) =>
    state.rules.some((r) => r.active && r.id === row.id && r.proposal === row.proposal),
  );
  return grants.length || rules.length ? { grants, rules } : null;
}
function summary(state, { report, ref }) {
  const records = ref.files.map((f) => ({
    key: f.key,
    path: f.path,
    hash: f.hash,
    kind: f.kind,
    area: f.area,
    target: f.target,
    related: f.related ?? [],
    mode: f.mode ?? null,
    reason: f.reason ?? null,
    holds: f.holds ?? [],
    pendingReview: f.pendingReview === true,
    priorHolds: f.priorHolds ?? [],
    carried: currentCarry(state, ref, f),
    releaseHolds: f.releaseHolds ?? null,
    grants: (state.projection ?? state).grants
      .filter((g) => g.library === ref.id && g.key === f.key)
      .map((g) => g.work),
  }));
  const byKey = new Map(ref.files.map((f) => [f.key, f]));
  const issues = report.issues.map((issue) => {
    const f = byKey.get(issue.key),
      id = f && bound(issue, f);
    const reviewed = id && f.reviews?.find((r) => r.id === id);
    return {
      ...issue,
      id,
      action: reviewed?.action ?? null,
      note: reviewed?.note ?? null,
      evidence: reviewed?.evidence,
    };
  });
  const unassigned = records.filter((f) => !f.mode && f.target === ref.work && !f.area).length;
  const reviewed = issues.filter((i) => i.action).length;
  const placed = records.length - unassigned;
  return {
    work: ref.work,
    library: ref.id,
    edition: ref.edition ?? 1,
    index: ref.index,
    previous: (ref.editions ?? []).map((p) => ({
      edition: p.edition ?? 1,
      index: p.index,
      files: p.files.length,
    })),
    pendingReview: records.filter((f) => f.pendingReview).length,
    total: records.length,
    placed,
    unassigned,
    suggested: records.filter((f) => !f.mode && f.area && f.target === ref.work).length,
    classified: records.filter((f) => f.mode).length,
    reviewed,
    pending: issues.length - reviewed,
    held: issues.filter((i) => i.action === 'hold').length,
    integrity: report.ok,
    issues,
    records,
    sourceChanges: report.comparison,
    links: report.restoredLinks,
    excluded: ref.skipped.length,
  };
}

export function coverage(root, state, input) {
  const result = summary(state, diagnose(root, state, input));
  if (input.entries !== undefined) {
    if (!Array.isArray(input.entries)) throw Error('Expected a list of placements.');
    const current = new Map(result.records.map((r) => [r.path, r.hash]));
    const missing = [],
      changed = [],
      duplicates = [],
      seen = new Set();
    for (const e of input.entries) {
      if (typeof e?.path !== 'string') throw Error('Invalid placement path.');
      if (seen.has(e.path)) {
        duplicates.push(e.path);
        continue;
      }
      seen.add(e.path);
      if (!current.has(e.path)) missing.push(e.path);
      else if (current.get(e.path) !== e.hash) changed.push(e.path);
    }
    result.drift = { missing, changed, duplicates, added: [...current.keys()].filter((p) => !seen.has(p)) };
  }
  return result;
}

function evidence(proof, byPath) {
  const f = byPath.get(proof?.path);
  const line = proof?.line;
  if (!f || proof.hash !== f.hash || !Number.isSafeInteger(line) || line < 1 || line > f.lines)
    throw Error('Cite a current source hash and line number.');
  return { path: f.path, line, hash: f.hash };
}

export function organize(root, state, input, newIds) {
  const view = diagnose(root, state, input);
  const { ref, report } = view;
  if (!report.ok) throw Error('Source or archive changed. Compare with audit before proceeding.');
  const { works = [], entries, partial = false } = input;
  if (
    !Array.isArray(entries) ||
    !Array.isArray(works) ||
    typeof partial !== 'boolean' ||
    (partial ? !entries.length : entries.length !== ref.files.length)
  )
    throw Error('Review every archived source exactly once or select pending changes.');
  const byPath = new Map(ref.files.map((f) => [f.path, f]));
  const keys = new Set(
    entries.map((e) => {
      const f = byPath.get(e?.path);
      if (partial && !f?.pendingReview) throw Error('Only pending changes can be organized separately.');
      return f?.key;
    }),
  );
  const fixed = new Set([...keys].filter((key) => !ref.files.find((f) => f.key === key)?.carried));
  if (state.grants.some((g) => g.library === ref.id && fixed.has(g.key)))
    throw Error('Review and revoke published references for this library before reorganizing it.');
  const fromLibrary = sourcedProposals(state, ref.id, fixed);
  const selected = new Set([
    ...state.rules.filter((r) => r.active).map((r) => r.proposal),
    ...state.exceptions.filter((e) => !e.usedBy).map((e) => e.proposal),
  ]);
  if (
    state.questions.some((q) =>
      q.proposals.some((p) => (q.status === 'open' || selected.has(p.id)) && fromLibrary.has(p.id)),
    )
  )
    throw Error('Resolve source proposals and retire active decisions before reclassifying this library.');
  if (new Set(works.map((w) => w.id)).size !== works.length) throw Error('Duplicate work ID.');
  for (const w of works) {
    if (state.works.some((old) => old.id === w.id)) {
      if (workBy(state, w.id).title !== w.title) throw Error('Existing work title differs. Review the target.');
    } else {
      addWork(state, w.id, w.title, w.group);
      newIds.push(w.id);
    }
  }
  const unresolved = new Set(byPath.keys());
  const issues = new Map();
  for (const i of report.issues) {
    if (!issues.has(i.key)) issues.set(i.key, []);
    issues.get(i.key).push(i);
  }
  for (const f of ref.files) {
    const lines = read(inside(root, f.page)).split('\n');
    f.lines = lines.length - (lines.at(-1) === '' ? 1 : 0);
  }
  for (const e of entries) {
    const f = byPath.get(e?.path);
    if (!f || !unresolved.delete(e.path) || f.hash !== e.hash)
      throw Error('Unknown, duplicate, or changed source. Rebuild the review.');
    const { target, related = [], mode, reviews = [], holds = [] } = e;
    if (
      !modes.includes(mode) ||
      !Array.isArray(related) ||
      !Array.isArray(reviews) ||
      !Array.isArray(holds) ||
      new Set([target, ...related]).size !== related.length + 1
    )
      throw Error('Review mode or work scopes are invalid.');
    for (const id of [target, ...related]) workBy(state, id);
    const pageIssues = issues.get(f.key) ?? [];
    const decisions = new Map();
    for (const r of reviews) {
      if (
        decisions.has(r.reason) ||
        !pageIssues.some((i) => i.reason === r.reason) ||
        !Object.hasOwn(actions, r.reason) ||
        !actions[r.reason].includes(r.action)
      )
        throw Error('The review must match an observed warning and its permitted action.');
      const row = { reason: r.reason, action: r.action, note: note(r.note) };
      if (r.action === 'supported') {
        row.evidence = evidence(r.evidence, byPath);
        if (row.evidence.path === f.path) throw Error('Cite a different source for corroboration.');
      }
      if (r.action === 'example' && pageIssues.some((i) => i.reason === r.reason && i.machinePath))
        throw Error('Machine-specific paths cannot be classified as examples.');
      decisions.set(r.reason, row);
    }
    const resolved = [];
    for (const i of pageIssues) {
      const r = decisions.get(i.reason);
      if (!r) {
        if (Object.hasOwn(actions, i.reason)) throw Error('Review each path, length and evidence warning.');
        continue;
      }
      resolved.push({ ...r, id: bound(i, f), locations: i.locations ?? [] });
    }
    const blocked = holds.map((h) => {
      if (
        !Number.isInteger(h.first) ||
        !Number.isInteger(h.last) ||
        h.first < 1 ||
        h.last < h.first ||
        h.last > f.lines
      )
        throw Error('Invalid source hold range.');
      return {
        first: h.first,
        last: h.last,
        note: note(h.note),
        ...(h.evidence && { evidence: evidence(h.evidence, byPath) }),
      };
    });
    if (f.priorHolds?.length && ['decision', 'reference', 'procedure'].includes(mode)) {
      if (!blocked.length && !resolved.some((r) => r.action === 'hold') && !e.releaseHolds)
        throw Error('Review prior holds. Apply holds for the new edition or explain why they no longer apply.');
      if (e.releaseHolds !== undefined) f.releaseHolds = note(e.releaseHolds);
      delete f.priorHolds;
    }
    Object.assign(f, { target, related, mode, reason: note(e.reason), reviews: resolved, holds: blocked });
    delete f.pendingReview;
    checkCarried(root, state, ref.id, f);
  }
  // A prior instruction must not be revived after a change to its sharing policy.
  const reclassified = sourcedProposals(state, ref.id, keys);
  for (const rule of state.rules)
    for (const past of rule.history) if (reclassified.has(past.proposal)) past.sourceStale = true;
  ref.organized = ref.files.every((f) => f.mode);
  return {
    ...summary(state, view),
    works: state.works.map(({ id, title, note }) => ({ id, title, note })),
    activated: 0,
  };
}
