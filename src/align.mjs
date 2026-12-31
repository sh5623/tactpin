// Carries reviewed excerpt ranges across an edit of the same note, or refuses.
//
// alignRanges(before, after, ranges) takes two raw Markdown strings and the
// inclusive, 1-based, sorted line ranges that were reviewed in 'before'. It
// answers with the positions of the same lines in 'after' only when every
// fragment is identical, occurs exactly once in each version, and keeps its
// order without overlap. Anything else returns null so the caller asks for a
// new review. A result never covers a line that was not reviewed: each range
// keeps its length and its exact text, only its position moves.

const LF = '\n';
const BLANK = /^\s*$/;

function indexLines(lines) {
  const index = new Map();
  for (let i = 0; i < lines.length; i += 1) {
    const at = index.get(lines[i]);
    if (at) at.push(i);
    else index.set(lines[i], [i]);
  }
  return index;
}

// 0-based start of the only occurrence of 'fragment' in 'lines'; -1 when it is
// missing, repeated, or the shared comparison budget is spent. The search
// starts from the fragment's rarest line, so a fragment holding one distinctive
// line costs a single comparison pass.
function locateOnce(lines, index, fragment, budget) {
  let anchor = 0;
  let candidates = null;
  for (let j = 0; j < fragment.length; j += 1) {
    const at = index.get(fragment[j]);
    if (!at) return -1;
    if (!candidates || at.length < candidates.length) {
      anchor = j;
      candidates = at;
      if (at.length === 1) break;
    }
  }
  let found = -1;
  for (const position of candidates) {
    const start = position - anchor;
    if (start < 0 || start + fragment.length > lines.length) continue;
    let same = 0;
    while (same < fragment.length && lines[start + same] === fragment[same]) same += 1;
    budget.left -= same + 1;
    if (budget.left < 0) return -1;
    if (same === fragment.length) {
      if (found !== -1) return -1;
      found = start;
    }
  }
  return found;
}

export function alignRanges(before, after, ranges) {
  if (typeof before !== 'string' || typeof after !== 'string') return null;
  if (!Array.isArray(ranges) || ranges.length === 0) return null;
  const source = before.split(LF);
  const target = after.split(LF);

  const fragments = [];
  let reviewedThrough = 0;
  for (const range of ranges) {
    if (range === null || typeof range !== 'object') return null;
    const { first, last } = range;
    if (!Number.isInteger(first) || !Number.isInteger(last)) return null;
    if (first <= reviewedThrough || last < first || last > source.length) return null;
    const fragment = source.slice(first - 1, last);
    if (fragment.every((line) => BLANK.test(line))) return null;
    fragments.push({ first, fragment });
    reviewedThrough = last;
  }

  // Linear in the size of both versions; a pathological input ends in null.
  const budget = { left: 32 * (source.length + target.length) + 4096 };
  const sourceIndex = indexLines(source);
  const targetIndex = indexLines(target);
  const aligned = [];
  let alignedThrough = 0;
  for (const { first, fragment } of fragments) {
    if (locateOnce(source, sourceIndex, fragment, budget) !== first - 1) return null;
    const start = locateOnce(target, targetIndex, fragment, budget);
    if (start < alignedThrough) return null;
    aligned.push({ first: start + 1, last: start + fragment.length });
    alignedThrough = start + fragment.length;
  }
  return aligned;
}
