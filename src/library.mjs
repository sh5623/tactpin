// Imported files are evidence. No document, hook or script is executed during import.
import { basename, dirname, relative, join, resolve } from 'node:path';
import { realpathSync } from 'node:fs';
import { loadState } from './records.mjs';
import { scanLibrary, transferPlan } from './transfer.mjs';
import { labels, workBy, addWork } from './pages.mjs';
import { digest, inside, read, sha, stat } from './vault.mjs';
import { isRetired } from './retirement.mjs';
import { alignRanges } from './align.mjs';
import { suspendSources } from './loop.mjs';
import { overlaps, validId, checkPreference } from './projects.mjs';

function library(state, id, work, shared = false) {
  const ref = state.libraries.find(
    (r) =>
      r.id === id &&
      (r.work === work || (shared && state.grants.some((g) => g.work === work && g.library === r.id))),
  );
  if (!ref) throw Error('Unknown library for this work.');
  return ref;
}
function checked(root, f) {
  const body = read(inside(root, f.page));
  if (sha(body) !== f.hash) throw Error('A source changed. Review the original and import a new edition.');
  return body;
}
function scanOriginal(root, from, format) {
  if (typeof from !== 'string' || resolve(from) !== from || realpathSync(from) !== from || overlaps(from, root))
    throw Error('Choose a separate, absolute source directory.');
  const scan = scanLibrary(from, format),
    plan = transferPlan(scan);
  return { scan, plan };
}
export function previewImport(root, state, input, writes, newIds) {
  const w = workBy(state, input.work),
    id = input.library;
  if (!validId(id) || state.libraries.some((r) => r.id === id)) throw Error('Choose an unused library ID.');
  const { scan, plan } = scanOriginal(root, input.from, input.format ?? 'auto');
  if (!scan.files.length) throw Error('No portable Markdown pages found.');
  const map = input.map ?? {};
  if (typeof map !== 'object' || Array.isArray(map)) throw Error('Use a map of source areas to work definitions.');
  const targets = [];
  for (const [area, dest] of Object.entries(map)) {
    if (!plan.areas.includes(area) || !validId(dest?.id)) throw Error('Unknown source area or destination ID.');
    if (!state.works.some((row) => row.id === dest.id)) {
      addWork(state, dest.id, dest.title, dest.group);
      newIds.push(dest.id);
    }
    const { note, title } = workBy(state, dest.id);
    targets.push({ area, work: dest.id, title, note });
  }
  const ref = stageEdition(root, state, writes, { w, id, targets, scan, plan });
  state.libraries.push(ref);
  return {
    plan,
    library: id,
    work: w.id,
    targets,
    index: ref.index,
    files: ref.files.length,
    fingerprint: ref.seen,
    approved: 0,
  };
}

// Each edition is self-contained. Relative Markdown links continue to point at
// that edition, including when a later one removes or renames a page.
function stageEdition(root, state, writes, { w, id, targets, scan, plan, previous }) {
  const edition = previous ? (previous.edition ?? 1) + 1 : 1;
  const dir = join(labels(state).refs, edition === 1 ? id : id + '.v' + edition);
  if (stat(inside(root, dir)))
    throw Error('Existing archive directory. Inspect the destination before continuing.');
  const keys = new Map(previous?.files.map((f) => [f.path, f.key]));
  let serial = previous?.serial ?? keys.size;
  const names = new Set();
  const files = scan.files.map((f) => {
    const filename = basename(f.path);
    const key = keys.get(f.path) ?? String(++serial).padStart(4, '0');
    // Keep relative paths in the private archive so its original links work offline.
    // Host instruction filenames are inert here. Never activate them as nested skills.
    const reserved = /^(?:agents(?:\.override)?|claude(?:\.local)?|skill|soul|memory|_index)\.md$/i.test(filename);
    const local = reserved ? key + '-' + filename : filename;
    const page = join(dir, dirname(f.path), local);
    if (names.has(page.normalize().toLowerCase()) || Buffer.byteLength(local) > 255)
      throw Error('Review duplicate or overlong Markdown names before importing.');
    names.add(page.normalize().toLowerCase());
    inside(root, page);
    const hash = sha(f.text);
    if (hash !== f.hash || Buffer.byteLength(f.text) !== f.bytes)
      throw Error('Source encoding must be preserved byte for byte.');
    writes.push({ key: page, old: null, body: f.text });
    return {
      key,
      page,
      path: f.path,
      kind: f.kind,
      area: f.area ?? null,
      target: targets.find((row) => row.area === f.area)?.work ?? w.id,
      review: f.review,
      hash,
      bytes: f.bytes,
    };
  });
  const index = join(dir, '_index.md');
  const ref = {
    work: w.id,
    id,
    edition,
    serial,
    index,
    targets,
    format: scan.format,
    files,
    skipped: scan.skipped,
    links: plan.links,
    linkIssues: plan.linkIssues,
    seen: digest(files),
    created: new Date().toISOString(),
  };
  const groups = [...new Set(files.map((f) => f.kind))];
  const rows = groups.flatMap((kind) => [
    '## ' + kind,
    '',
    ...files
      .filter((f) => f.kind === kind)
      .map(
        (f) =>
          '- [' +
          f.path.replace(/[\[\]]/g, '') +
          '](' +
          relative(dir, f.page).split('/').map(encodeURIComponent).join('/') +
          ')' +
          (f.review ? ' · ⚑' : ''),
      ),
    '',
  ]);
  const indexBody = [
    '# ' + w.title + ' · ' + id,
    '',
    state.lang === 'ko'
      ? '원문 보관본입니다. 적용할 항목만 확인하고 승인하세요.'
      : 'Reference copies. Review individual items before use.',
    '',
    ...rows,
  ].join('\n');
  ref.indexHash = sha(indexBody);
  writes.push({ key: index, body: indexBody, old: null });
  return ref;
}

function checkEdition(root, ref) {
  const body = read(inside(root, ref.index));
  if (ref.indexHash && sha(body) !== ref.indexHash)
    throw Error('The previous source index changed. Check the archive before continuing.');
  for (const f of ref.files) checked(root, f);
}

export function sourcedProposals(state, id, keys) {
  const touched = new Set();
  for (const question of state.questions) {
    for (const p of question.proposals) {
      // Older proposals carried only a source label. Identical proposals may
      // also have been made independently by multiple people or tools.
      const labels = [p.source, ...(p.origins ?? []).map((o) => o.source)];
      if (
        p.sources?.some((r) => r.library === id && keys.has(r.key)) ||
        labels.some((label) => {
          const match = /^([^/]+)\/(\d+)@[a-f0-9]{12}#\d+-\d+$/.exec(label);
          return match && match[1] === id && keys.has(match[2]);
        })
      )
        touched.add(p.id);
    }
  }
  return touched;
}

// Stable keys follow relative paths. A source change can invalidate another
// page even when that page's own bytes did not change (corroboration or holds).
function compareEdition(ref, scan) {
  const old = new Map(ref.files.map((f) => [f.path, f]));
  const current = new Map(scan.files.map((f) => [f.path, f.hash]));
  const removed = ref.files.filter((f) => !current.has(f.path)).map((f) => f.path);
  const added = [],
    changed = [],
    affected = [];
  for (const [path, hash] of current) {
    if (!old.has(path)) added.push(path);
    else if (old.get(path).hash !== hash) changed.push(path);
  }
  const dependents = new Map();
  for (const f of ref.files) {
    for (const row of [...(f.reviews ?? []), ...(f.holds ?? [])]) {
      if (!row.evidence) continue;
      const path = row.evidence.path;
      if (!dependents.has(path)) dependents.set(path, []);
      dependents.get(path).push(f.path);
    }
  }
  const dirty = new Set([...removed, ...changed]);
  for (const path of dirty) {
    for (const other of dependents.get(path) ?? []) {
      if (dirty.has(other)) continue;
      dirty.add(other);
      affected.push(other);
    }
  }
  return { added, changed, removed, affected };
}

export function previewUpdate(root, state, input, writes) {
  const ref = library(state, input.library, input.work);
  if (input.map !== undefined || (input.format !== undefined && input.format !== ref.format))
    throw Error('Keep the imported format for updates. Review assignments through organize.');
  checkEdition(root, ref);
  const { scan, plan } = scanOriginal(root, input.from, ref.format);
  const diff = compareEdition(ref, scan);
  const result = {
    work: ref.work,
    library: ref.id,
    edition: ref.edition ?? 1,
    index: ref.index,
    ...diff,
    plan,
    approved: 0,
  };
  if (!diff.added.length && !diff.changed.length && !diff.removed.length) return { ...result, unchanged: true };

  const pending = new Set([...diff.added, ...diff.changed, ...diff.affected]);
  const invalid = new Set([...pending, ...diff.removed]);
  const old = new Map(ref.files.map((f) => [f.path, f]));
  const keys = new Set(ref.files.filter((f) => invalid.has(f.path)).map((f) => f.key));
  const retained = new Set();
  const changedGrants = (g) => g.library === ref.id && keys.has(g.key) && !retained.has(g);
  const withdrawn = new Map(
    state.grants.filter(changedGrants).map((g) => {
      const f = ref.files.find((f) => f.key === g.key);
      return [g, { ...g, path: f.path, ...readGrant(checked(root, f), f, g) }];
    }),
  );
  const next = stageEdition(root, state, writes, {
    w: workBy(state, ref.work),
    id: ref.id,
    targets: ref.targets,
    scan,
    plan,
    previous: ref,
  });
  for (const f of next.files) {
    const previous = old.get(f.path);
    if (!pending.has(f.path)) {
      const { page, area, review } = f;
      Object.assign(f, previous, { page, area, review });
    } else {
      // Preserve prior placement as a hint only. Line numbers, holds and
      // evidence are tied to the old digest and must be reviewed afresh.
      Object.assign(f, {
        target: previous?.target ?? f.target,
        related: previous?.related ?? [],
        mode: 'candidate',
        pendingReview: true,
        reviewedEdition: next.edition,
        reason: state.lang === 'ko' ? '새 판 검토 대기' : 'Review this edition before sharing.',
        reviews: [],
        holds: [],
      });
      const priorHolds = [
        ...(previous?.priorHolds ?? []),
        ...(previous?.holds ?? []),
        ...(previous?.reviews ?? []).filter((r) => r.action === 'hold'),
      ];
      if (priorHolds.length) f.priorHolds = priorHolds;
    }
  }
  const stale = sourcedProposals(state, ref.id, keys);
  const preserved = [];
  const bodies = new Map(scan.files.map((row) => [row.path, row.text]));
  const affected = new Set(diff.affected);
  for (const f of next.files) {
    const prev = old.get(f.path);
    // A hold, mask, dependency or ambiguous match requires fresh review.
    // Keep changes to the rest of the page private until the owner reviews it.
    if (
      !f.pendingReview ||
      !prev ||
      affected.has(f.path) ||
      prev.kind !== f.kind ||
      prev.reviews?.length ||
      prev.holds?.length ||
      prev.priorHolds?.length ||
      (prev.mode && !['decision', 'reference', 'procedure'].includes(prev.mode) && !prev.carried)
    )
      continue;
    const before = checked(root, prev),
      after = bodies.get(f.path);
    const carry = { grants: [], rules: [] };
    for (const [g, approved] of withdrawn) {
      if (g.key !== f.key) continue;
      const ranges = alignRanges(before, after, approved.ranges);
      if (!ranges || ranges.some((r) => isRetired(after, r.first, r.last))) continue;
      let rendered;
      try {
        rendered = renderRanges(after, retainedPage(f, g.work), g.work, ranges);
      } catch {
        continue;
      } // A legacy selection may now need a fresh review.
      if (digest(rendered.passages) !== digest(approved.passages)) continue;
      const value = {
        library: g.library,
        key: g.key,
        work: g.work,
        ranges,
        hash: rendered.hash,
        deliveryHash: g.deliveryHash ?? g.hash,
      };
      for (const oldKey of Object.keys(g)) delete g[oldKey];
      Object.assign(g, value);
      retained.add(g);
      carry.grants.push({ work: g.work, hash: g.hash, ranges });
    }
    for (const rule of state.rules) {
      if (!rule.active || !stale.has(rule.proposal)) continue;
      const p = state.questions.find((q) => q.id === rule.question)?.proposals.find((o) => o.id === rule.proposal);
      if (p?.sources?.length !== 1) continue;
      const source = p.sources[0];
      if (source.library !== ref.id || source.key !== f.key) continue;
      const [aligned] = alignRanges(before, after, [source]) ?? [];
      if (!aligned || isRetired(after, aligned.first, aligned.last)) continue;
      try {
        const text = reviewedExcerpt(after, retainedPage(f, rule.works[0]), aligned, rule.works[0]);
        if (text.normalize().replace(/\r\n?/g, '\n').trim() !== rule.text) continue;
      } catch {
        continue;
      }
      Object.assign(source, aligned);
      stale.delete(rule.proposal);
      carry.rules.push({ id: rule.id, proposal: rule.proposal, works: rule.works, ...aligned });
    }
    if (carry.grants.length || carry.rules.length) {
      f.carried = carry;
      preserved.push({ key: f.key, path: f.path, ...carry });
    }
  }
  state.grants = state.grants.filter((g) => !changedGrants(g));
  const grants = [...withdrawn].filter(([g]) => !retained.has(g)).map(([, row]) => row);
  const suspended = { grants, ...suspendSources(state, stale) };
  const { editions = [], ...snapshot } = ref;
  next.editions = [...editions, snapshot];
  next.organized = ref.organized;
  state.libraries[state.libraries.indexOf(ref)] = next;
  return {
    ...result,
    previousIndex: ref.index,
    index: next.index,
    edition: next.edition,
    suspended,
    preserved,
    pending: next.files
      .filter((f) => f.pendingReview)
      .map(({ key, path, hash, priorHolds = [] }) => ({ key, path, hash, priorHolds })),
  };
}

export function audit(root, state, input) {
  const ref = library(state, input.library, input.work);
  const issues = [],
    seen = new Map();
  let intact = 0,
    bytes = 0,
    cases = 0,
    lessons = 0;
  const links = ref.links.total;
  const byPath = new Map(ref.files.map((f) => [f.path, f.key]));
  for (const issue of ref.linkIssues)
    issues.push({ key: byPath.get(issue.path), reason: issue.type, line: issue.line });
  for (const f of ref.files) {
    const warn = (reason, more = {}) => issues.push({ key: f.key, reason, ...more });
    let body;
    try {
      body = checked(root, f);
    } catch {
      warn('missing-or-changed');
      continue;
    }
    intact++;
    bytes += f.bytes;
    const rows = body.split('\n');
    const locate = (fn) => rows.flatMap((line, n) => (fn(line) ? [n + 1] : []));
    const field = (key) => new RegExp('^' + key + ':\\s*(\\d{4}-\\d{2}-\\d{2})', 'm').exec(body)?.[1];
    const age = (key) => (field(key) ? (Date.now() - Date.parse(field(key))) / 86400000 : 0);
    if (age('updated') > 60) warn('review-age');
    if (age('verified_at') > 30) warn('evidence-age');
    if (f.kind === 'inbox' && Math.max(age('updated'), age('created')) > 7) warn('pending-age');
    if (f.kind === 'lesson') {
      lessons++;
      const locations = locate((l) => /^- /.test(l) && !/[0-9\x60]|\[\[|https?:|출처|근거|verified_at/i.test(l));
      if (locations.length) warn('check-evidence', { lines: locations.length, locations });
    }
    if (f.kind === 'check') cases += (body.match(/^- (?:기대|expected): .+/gim) ?? []).length;
    const paths = locate((line) => /(?:\/Users\/|\/home\/|[A-Z]:\\Users\\)/.test(line));
    if (paths.length) warn('local-path', { locations: paths, machinePath: rows.some(machine) });
    const long = locate((line) => [...line].length > 600);
    if (f.bytes > 65536 || rows.length > 500 || long.length)
      warn('large-page', { locations: long, lines: rows.length, bytes: f.bytes });
    for (const line of new Set(
      body
        .split('\n')
        .map((t) => t.trim())
        .filter((t) => t.length > 65 && !t.startsWith('|')),
    )) {
      const id = sha(line);
      if (seen.has(id)) warn('repeated-line', { other: seen.get(id) });
      else seen.set(id, f.key);
    }
  }
  // A digest match alone cannot establish that the copied pages are still traversable.
  let restoredLinks;
  try {
    const pages = transferPlan(scanLibrary(dirname(inside(root, ref.index)), 'generic'));
    const known = new Set(ref.linkIssues.map((row) => digest([row.path, row.type, row.line])));
    const added = pages.linkIssues.filter((row) => !known.has(digest([row.path, row.type, row.line])));
    restoredLinks = {
      total: pages.links.total,
      issues: pages.linkIssues.length,
      added: added.length,
      index: pages.files.some((f) => f.path === '_index.md' && (!ref.indexHash || ref.indexHash === f.hash)),
      omitted: pages.omitted.issues,
    };
    for (const row of added) issues.push({ reason: 'copy-' + row.type, line: row.line, path: row.path });
  } catch {
    restoredLinks = { index: false };
    issues.push({ reason: 'check-copied-links' });
  }
  let comparison;
  if (input.from) {
    const scan = scanLibrary(input.from, input.format ?? ref.format);
    const map = new Map(scan.files.map((f) => [f.path, f.hash]));
    const changed = ref.files.filter((f) => map.get(f.path) !== f.hash);
    const prior = new Set(ref.files.map((f) => f.path));
    comparison = {
      changedOrMissing: changed.length,
      added: scan.files.filter((f) => !prior.has(f.path)).length,
      total: scan.files.length,
    };
  }
  return {
    library: ref.id,
    total: ref.files.length,
    intact,
    bytes,
    links,
    restoredLinks,
    cases,
    lessons,
    comparison,
    issues,
    ok:
      intact === ref.files.length &&
      restoredLinks.index &&
      !restoredLinks.added &&
      !restoredLinks.omitted &&
      (!comparison || (!comparison.changedOrMissing && !comparison.added)),
  };
}

export function assign(state, input) {
  const ref = library(state, input.library, input.work);
  if (!Array.isArray(input.keys) || !input.keys.length || new Set(input.keys).size !== input.keys.length)
    throw Error('Choose distinct source keys.');
  const work = workBy(state, input.target);
  const moved = input.keys.map((key) => {
    const page = ref.files.find((f) => f.key === key);
    if (!page) throw Error('Unknown source key.');
    if (page.mode) throw Error('Use organize to update a reviewed assignment.');
    const previous = page.target;
    page.target = work.id;
    return { key, path: page.path, previous };
  });
  return { library: ref.id, work: work.id, title: work.title, moved, approved: 0 };
}

// Search only local copies. A connected agent can see only explicitly published passages.
export function sources(root, state, input) {
  const ref = library(state, input.library, input.work, !!input.by);
  const query = String(input.query ?? '')
    .normalize()
    .toLowerCase();
  const selected = [];
  for (const f of ref.files) {
    if (input.key !== undefined && input.key !== f.key) continue;
    const grant = state.grants.find((g) => g.library === ref.id && g.key === f.key && g.work === input.work);
    if (input.by && !grant) continue;
    const doc = state.documents?.find((d) => d.library === ref.id && d.key === f.key);
    const body = doc ? state.bodies?.get(doc.page) : checked(root, f);
    if (body === undefined) throw Error('Canonical page unavailable. Check documents.');
    const approved = input.by
      ? grant.currentPassages
        ? { passages: grant.currentPassages, text: grant.currentPassages.join('\n\n…\n\n') }
        : readGrant(body, f, grant)
      : null;
    const text = approved ? approved.text : body;
    const lines = text.split('\n');
    const line = query ? lines.findIndex((s) => s.normalize().toLowerCase().includes(query)) : -1;
    if (query && line === -1 && (input.by || !f.path.normalize().toLowerCase().includes(query))) continue;
    selected.push({
      key: f.key,
      ...(input.by
        ? {}
        : { path: f.path, kind: f.kind, area: f.area, target: f.target, related: f.related ?? [], mode: f.mode }),
      approved: !!grant,
      ...(input.key ? { text } : line >= 0 ? { line: line + 1, excerpt: lines[line].slice(0, 280) } : {}),
      ...(input.key && approved?.passages.length > 1 ? { passages: approved.passages } : {}),
    });
  }
  return { library: ref.id, pages: selected };
}
function excerpt(body, input) {
  const lines = body.split('\n'),
    a = input.first ?? 1,
    b = input.last ?? lines.length;
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < a || b > lines.length)
    throw Error('Select a valid line range.');
  return lines.slice(a - 1, b).join('\n');
}
export const machine = (line) =>
  /(?:^|[^\w./*-])(?:\/(?:Users|home)\/(?!me(?:\/|$))[^/\s\x60]+\/|[A-Z]:\\Users\\)/i.test(line);

export function reviewedExcerpt(body, f, input, target) {
  if (f.pendingReview || f.priorHolds?.length) throw Error('Review this edition before approving a passage.');
  if (!f.mode) return excerpt(body, input);
  if (['archive', 'private', 'candidate', 'case'].includes(f.mode))
    throw Error('This page is for local review only.');
  if (![f.target, ...f.related].includes(target)) throw Error('Choose one of the reviewed work scopes.');
  const { first, last } = input;
  if (!Number.isInteger(first) || !Number.isInteger(last)) throw Error('Select specific reviewed lines.');
  if (
    f.holds.some((h) => h.first <= last && h.last >= first) ||
    f.reviews.some(
      (r) => r.action === 'hold' && (!r.locations.length || r.locations.some((n) => n >= first && n <= last)),
    )
  )
    throw Error('Review the conflicting or unsupported lines before use.');
  let text = excerpt(body, input);
  if (f.reviews.some((r) => r.action === 'mask'))
    text = text.replace(/(?:\/Users\/|\/home\/|[A-Z]:\\Users\\)[^\x60\n]*/g, '{{LOCAL_PATH}}');
  if (f.reviews.some((r) => r.action === 'segment' && r.locations.some((n) => n >= first && n <= last)))
    throw Error('Keep the oversized line in the archive. Propose a short, independently reviewed summary.');
  if (machine(text) || Buffer.byteLength(text) > 3200) throw Error('Select a shorter portable passage.');
  return text;
}

// Preserve the exact boundaries of every selection. Never turn separated
// passages into a single wider interval that could expose unapproved lines.
function renderRanges(body, f, work, ranges) {
  if (!Array.isArray(ranges) || !ranges.length) throw Error('Missing approved line ranges.');
  let end = 0;
  const passages = ranges.map((range) => {
    if (!Number.isInteger(range.first) || !Number.isInteger(range.last) || range.first <= end)
      throw Error('Choose distinct, non-overlapping passages. Use replace to change the selection.');
    const text = reviewedExcerpt(body, f, range, work);
    if (!text.trim()) throw Error('Empty reference.');
    checkPreference(text);
    end = range.last;
    return text;
  });
  const hash = digest([f.hash, f.reviewedEdition ?? 1, ranges, passages]);
  return { passages, text: passages.join('\n\n…\n\n'), hash };
}

function retainedPage(f, work) {
  return { ...f, pendingReview: false, mode: 'reference', target: work, related: [], holds: [], reviews: [] };
}

// Only the exact previously published grants may be read while the new
// material waits for classification. This path is never used for adoption.
function grantPage(f, grant) {
  if (!f.pendingReview || !grant) return f;
  const saved = f.carried?.grants.find((g) => g.work === grant.work);
  if (!saved || saved.hash !== grant.hash || digest(saved.ranges) !== digest(grant.ranges) || f.priorHolds?.length)
    throw Error('Review the changed source before delivery.');
  return retainedPage(f, grant.work);
}

export function checkCarried(root, state, library, f) {
  if (!f.carried) return;
  const body = checked(root, f);
  for (const g of state.grants.filter((g) => g.library === library && g.key === f.key)) readGrant(body, f, g);
  for (const row of f.carried.rules) {
    const rule = state.rules.find((r) => r.id === row.id && r.active && r.proposal === row.proposal);
    if (!rule) continue;
    for (const work of rule.works) {
      const text = reviewedExcerpt(body, f, row, work).normalize().replace(/\r\n?/g, '\n').trim();
      if (text !== rule.text) throw Error('Revisit the retained decision before changing its scope.');
    }
  }
  delete f.carried;
}

function readGrant(body, f, grant) {
  f = grantPage(f, grant);
  if (!Object.hasOwn(grant, 'ranges')) {
    // Restore a single-passage grant from a previous release.
    const text = reviewedExcerpt(body, f, grant, grant.work);
    if (sha(text) !== grant.hash) throw Error('Reference scope or text changed. Review the grant.');
    const range = { first: grant.first ?? 1, last: grant.last ?? body.split('\n').length };
    return { ranges: [range], text, passages: [text] };
  }
  const rendered = renderRanges(body, f, grant.work, grant.ranges);
  if (Object.hasOwn(grant, 'first') || Object.hasOwn(grant, 'last') || rendered.hash !== grant.hash)
    throw Error('Reference scope or text changed. Review the grant.');
  return { ranges: grant.ranges, ...rendered };
}

export function restoreGrants(root, state) {
  for (const ref of state.libraries) {
    for (const prior of ref.editions ?? []) checkEdition(root, prior);
  }
  const seen = new Set();
  return state.grants.map((g) => {
    const f = state.libraries.find((l) => l.id === g.library)?.files.find((row) => row.key === g.key);
    const id = digest([g.library, g.key, g.work]);
    if (!f || seen.has(id)) throw Error('Restore has a dangling or duplicate reference.');
    seen.add(id);
    workBy(state, g.work);
    return { ...g, ...readGrant(checked(root, f), f, g) };
  });
}

export function publish(root, state, input) {
  const ref = library(state, input.library, input.work);
  const f = ref.files.find((p) => p.key === input.key);
  if (!f) throw Error('Unknown source.');
  const key = { library: ref.id, key: f.key, work: workBy(state, input.target ?? f.target ?? input.work).id };
  const pos = state.grants.findIndex((g) => g.library === key.library && g.key === key.key && g.work === key.work);
  const prior = state.grants[pos];
  const { first, last, revoke = false, replace = false } = input;
  if (typeof revoke !== 'boolean' || typeof replace !== 'boolean' || (revoke && replace))
    throw Error('Choose either revoke or replace.');
  if (revoke && first === undefined && last === undefined) {
    if (prior) state.grants.splice(pos, 1);
    return { ...key, revoked: true, removed: prior ?? null, ranges: [], text: '' };
  }
  if (!Number.isInteger(first) || !Number.isInteger(last)) throw Error('Select first and last line.');
  const body = checked(root, f);
  if (!revoke && isRetired(body, first, last)) throw Error('Check the retirement marker before publishing.');
  const previous = prior ? readGrant(body, f, prior) : null;
  const ranges = replace || !previous ? [] : [...previous.ranges];
  const index = ranges.findIndex((r) => r.first === first && r.last === last);
  if (revoke) {
    if (index < 0) throw Error('Choose the exact approved range to revoke.');
    ranges.splice(index, 1);
    if (!ranges.length) {
      state.grants.splice(pos, 1);
      return { ...key, revoked: true, removed: prior, ranges: [], text: '' };
    }
  } else if (index < 0) {
    ranges.push({ first, last });
    ranges.sort((a, b) => a.first - b.first);
  }
  const rendered = renderRanges(body, revoke ? grantPage(f, prior) : f, key.work, ranges);
  const grant = { ...key, ranges, hash: rendered.hash };
  if (revoke && f.carried) {
    const stored = f.carried.grants.find((g) => g.work === key.work);
    if (stored) Object.assign(stored, { ranges, hash: grant.hash });
  }
  if (prior && grant.hash === prior.hash && prior.deliveryHash) grant.deliveryHash = prior.deliveryHash;
  if (!prior) state.grants.push(grant);
  else state.grants[pos] = grant;
  return {
    ...key,
    ...rendered,
    ranges,
    replaces: replace ? (prior ?? null) : null,
    ...(revoke ? { revoked: true, removed: { first, last } } : {}),
    scope: 'reference-only',
  };
}
export function noteProposal(root, state, input) {
  const w = workBy(state, input.work);
  const body = read(inside(root, w.note));
  if (!Number.isInteger(input.first)) throw Error('Select note lines with first and last.');
  const text = excerpt(body, input);
  if (isRetired(body, input.first, input.last ?? body.split('\n').length))
    throw Error('Review the retired selection.');
  return { ...input, text, source: w.id + '@' + sha(body).slice(0, 12) + '#' + input.first };
}

export function sourceProposal(root, state, input) {
  const lib = library(state, input.library, input.work);
  const f = lib.files.find((f) => f.key === input.key);
  if (!f || !Number.isInteger(input.first) || !Number.isInteger(input.last))
    throw Error('Select a source and an explicit line range.');
  const work = workBy(state, input.target ?? f.target ?? input.work).id;
  const body = checked(root, f);
  if (isRetired(body, input.first, input.last)) throw Error('Review the retirement marker before adoption.');
  const text = reviewedExcerpt(body, f, input, work);
  return {
    ...input,
    work,
    text,
    source: lib.id + '/' + f.key + '@' + f.hash.slice(0, 12) + '#' + input.first + '-' + input.last,
  };
}

// Prior releases stored checks, not the worker's answer. Preserve the reviewed history
// without activating a decision in a potentially wider workspace.
export function previous(root, state, input, action) {
  const work = workBy(state, input.work).id;
  const id = input.library;
  if (!validId(id)) throw Error('Choose a local history ID.');
  state.archives ??= [];
  const row = state.archives.find((a) => a.id === id);
  if (action === 'history') {
    if (!row || row.work !== work) throw Error('Unknown archive.');
    return { project: row.project, items: row.items, tasks: row.tasks };
  }
  if (action === 'legacy') {
    if (
      row ||
      !validId(input.project) ||
      typeof input.from !== 'string' ||
      resolve(input.from) !== input.from ||
      overlaps(input.from, root)
    )
      throw Error('Choose an unused archive, work ID and prior private directory.');
    const old = loadState(input.from, input.project);
    if (!old.items.length && !old.tasks.length) throw Error('No prior project ledger.');
    const hash = digest(old);
    state.archives.push({ id, work, project: old.project, items: old.items, tasks: old.tasks, hash });
    return { work, id, hash, items: old.items.length, tasks: old.tasks.length, activated: 0 };
  }
  const item = row?.items.find((i) => i.id === input.item);
  if (
    !item ||
    row.work !== work ||
    item.status !== 'applied' ||
    !['decision', 'fact'].includes(item.kind) ||
    (item.workflow ?? null) !== (input.workflow ?? null)
  )
    throw Error('Review an applied item and its original workflow.');
  return {
    work,
    topic: item.topic,
    text: item.text,
    checks: item.checks ?? undefined,
    kind: item.kind,
    source: 'archive/' + id + '/' + item.id,
    expiry: input.expiry,
  };
}
