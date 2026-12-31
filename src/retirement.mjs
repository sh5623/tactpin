// Decides whether a reviewed line range of a Markdown note has been retired.
//
// isRetired(body, first, last) is true when a retirement mark covers the
// selected lines (1-based, inclusive): the frontmatter status, the lines' own
// or an ancestor heading, an annotation directly above their block, or a mark
// on a selected line. A mark is a marker in an annotation position: alone on a
// line, in brackets or as a hashtag at either end of a line, or as a leading
// label. Marker words inside ordinary prose or fenced code are not marks.
//
// Structure is read strictly. Headings are ATX lines and '=' underlines
// outside fenced code; a '-' underline counts as a rule, so it never ends a
// retired section early. An annotation covers the block it sits on and the
// next block, no further.

const ENDING = '(?:됨|함|합니다|했음|했습니다|되었음|되었습니다)?';
const KO_NOUN = '(?:줄|내용|규칙|항목|지침|절차|방식|문단|절|섹션|문서|도구)';
const EN_NOUN =
  '(?:rules?|items?|sections?|passages?|paragraphs?|notes?|pages?|lines?|steps?|guidance|content|instructions?|workflows?)';
const KO_MARK = '(?:폐기|사용\\s*중지)' + ENDING + '(?:\\s*된\\s*' + KO_NOUN + ')?';
const EN_MARK = '(?:deprecated|retired)(?:\\s+' + EN_NOUN + ')?';
const KO_LEAD = '(?:(?:아래\\s*' + KO_NOUN + '?(?:은|는)|이하|이\\s*' + KO_NOUN + '(?:은|는))\\s*)?';
const EN_LEAD =
  '(?:(?:(?:this|the)\\s+' + EN_NOUN + '(?:\\s+below)?|the\\s+following|everything\\s+below|below)' +
  '\\s+(?:is|are|was|were|has\\s+been|have\\s+been)\\s+(?:now\\s+)?)?';
const EN_STOP =
  'do\\s+not\\s+use(?:\\s+(?:this|these|it|them|anymore|any\\s+more|below|the\\s+following|(?:this|the)\\s+' +
  EN_NOUN + '(?:\\s+below)?))?';
const WHEN = '(?:[\\s,:·-]{0,3}(?:since\\s|as\\sof\\s)?[\\d./\\s년월일-]{0,24}(?:부터|부로|이후)?)';
const BRACKETED = '[\\[(（【<]\\s?(?:' + KO_MARK + '|' + EN_MARK + '|do\\s+not\\s+use)' + WHEN + '[\\])）】>]';
const HASHTAG = '#(?:폐기|사용[_-]?중지|deprecated|retired|do[_-]not[_-]use)(?![\\p{L}\\p{N}_/-])';

const ALONE = new RegExp('^(?:' + KO_LEAD + KO_MARK + '|' + EN_LEAD + EN_MARK + '|' + EN_STOP + ')$', 'iu');
const TAG_FIRST = new RegExp('^(?:' + BRACKETED + '|' + HASHTAG + ')', 'iu');
const TAG_LAST = new RegExp('(?:' + BRACKETED + '|(?:^|\\s)' + HASHTAG + ')[\\s.!:。]*$', 'iu');
const LABEL = new RegExp('^(?:(?:폐기|사용\\s*중지)됨?|deprecated|retired)\\s*(?:[:：]|\\s[-–—]\\s)\\s*\\S', 'iu');
const INTRO = /do\s+not\s+use[^:：]*[:：]$/i;
const STATUS = new RegExp(
  '^(?:status|state|상태)\\s*:\\s*[\'"\\[]?\\s*(?:' + KO_MARK + '|deprecated|retired|do[\\s_-]+not[\\s_-]+use)\\s*[\'"\\]]?\\s*(?:#.*)?$',
  'iu',
);
const FLAG = /^(?:deprecated|retired|폐기)\s*:\s*(?:true|yes|on)\s*(?:#.*)?$/i;

const FENCE = /^ {0,3}(\x60{3,}|~{3,})(.*)$/;
const ATX = /^ {0,3}(#{1,6})(?=[ \t]|$)/;
const RULE = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const EQUALS = /^ {0,3}=+[ \t]*$/;
const LIST = /^[\s>]*(?:[-*+]|\d+[.)])\s/;
const BLOCK = /^\s*(?:>|\||[-*+]\s|\d+[.)]\s)/;
const DATE =
  /\d{1,4}\s?(?:년|월|일)|\(?(?:\b(?:since|as of|on|from)\s)?\d{1,4}(?:[./-]\d{1,2}){0,2}\)?|부로|부터|자로|이후|기준/giu;

const indent = (line) => /^[\s>]*/.exec(line)[0].length;

// A line without quote, list, task-box and callout prefixes or emphasis.
function plain(line) {
  return line
    .replace(/<!--|-->/g, ' ')
    .replace(/^[\s>]*(?:(?:[-*+]|\d+[.)])\s+)?(?:\[[ xX]\]\s+)?(?:\[![\w-]+\][+-]?\s*)?/, '')
    .replace(/[*~\x60]+|==/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Whether plain text is nothing but a marker once dates and surrounding
// punctuation are gone. Annotations are short, so long lines are not examined.
const alone = (text) =>
  text.length <= 120 &&
  ALONE.test(text.replace(DATE, ' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/\s+/g, ' '));
const annotation = (line) => !/^\s*\|/.test(line) && alone(plain(line));
const tagged = (text) => TAG_FIRST.test(text) || TAG_LAST.test(text) || LABEL.test(text);
const retiredHeading = (text) => {
  const shown = plain(text);
  return alone(shown) || tagged(shown);
};
const retiredStatus = (line) => line.length <= 200 && (STATUS.test(line) || FLAG.test(line));

// Level and text of an ATX heading, without its closing hashes.
function heading(line) {
  const open = ATX.exec(line);
  if (!open) return null;
  let text = line.slice(open[0].length).trim();
  let end = text.length;
  while (end > 0 && text[end - 1] === '#') end -= 1;
  if (end === 0) text = '';
  else if (end < text.length && /[ \t]/.test(text[end - 1])) text = text.slice(0, end).trimEnd();
  return { level: open[1].length, text };
}

// A selected line that carries its own mark. A list item that is only a marker
// counts when it nests the line after it, and "Do not use:" opens a live list.
function retiredLine(lines, at) {
  const text = plain(lines[at]);
  if (tagged(text)) return true;
  if (!annotation(lines[at]) || INTRO.test(text)) return false;
  if (!LIST.test(lines[at])) return true;
  const next = lines[at + 1] ?? '';
  return next.trim() !== '' && indent(next) > indent(lines[at]);
}

// Kind of every line before 'stop': front, code, edge (fence delimiter),
// blank, rule, heading or text. 'info' holds a heading's level and text, or
// the opening line of the fence a code line belongs to.
function outline(lines, stop) {
  const kind = new Array(stop).fill('text');
  const info = new Array(stop);
  let front = [];
  let i = 0;
  if (lines[0].trimEnd() === '---') {
    const end = lines.findIndex((line, at) => at > 0 && /^(?:---|\.\.\.)[ \t]*$/.test(line));
    if (end > 0) {
      front = lines.slice(1, end);
      for (; i <= end && i < stop; i += 1) kind[i] = 'front';
      i = end + 1;
    }
  }
  let fence = null;
  for (; i < stop; i += 1) {
    const line = lines[i];
    const edge = FENCE.exec(line);
    const title = heading(line);
    if (fence) {
      info[i] = fence.top;
      const closes = edge && edge[1][0] === fence.mark && edge[1].length >= fence.size && !edge[2].trim();
      kind[i] = closes ? 'edge' : 'code';
      if (closes) fence = null;
    } else if (edge && !(edge[1][0] === '\x60' && edge[2].includes('\x60'))) {
      kind[i] = 'edge';
      info[i] = i;
      fence = { mark: edge[1][0], size: edge[1].length, top: i };
    } else if (!line.trim()) kind[i] = 'blank';
    else if (title) {
      kind[i] = 'heading';
      info[i] = title;
    } else if (RULE.test(line)) kind[i] = 'rule';
    else if (EQUALS.test(line) && i > 0 && kind[i - 1] === 'text' && !BLOCK.test(lines[i - 1])) {
      kind[i] = 'rule';
      kind[i - 1] = 'heading';
      info[i - 1] = { level: 1, text: lines[i - 1].trim() };
    }
  }
  return { kind, info, front };
}

// An annotation line in the block above 'start', or heading the single-line or
// quoted block just before it. A list item annotates only what it nests.
function annotatedAbove(lines, kind, info, start) {
  const top = kind[start] === 'code' || kind[start] === 'edge' ? info[start] : start;
  const depth = indent(lines[top]);
  const applies = (at) => annotation(lines[at]) && (!LIST.test(lines[at]) || indent(lines[at]) < depth);
  let at = top - 1;
  for (; at >= 0 && kind[at] === 'text'; at -= 1) if (applies(at)) return true;
  if (at < 0 || kind[at] !== 'blank') return false;
  while (at >= 0 && kind[at] === 'blank') at -= 1;
  if (at < 0 || kind[at] !== 'text') return false;
  let head = at;
  while (head > 0 && kind[head - 1] === 'text') head -= 1;
  const quoted = lines.slice(head, at + 1).every((line) => /^\s*>/.test(line));
  return (head === at || quoted) && applies(head);
}

export function isRetired(body, first, last) {
  if (typeof body !== 'string') throw Error('Missing note text.');
  const lines = body.split('\n');
  const a = first ?? 1;
  const b = last ?? lines.length;
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < a || b > lines.length)
    throw Error('Select a valid line range.');
  const { kind, info, front } = outline(lines, Math.min(lines.length, b + 1));
  if (front.some(retiredStatus)) return true;

  const open = [];
  for (let i = 0; i < a - 1; i += 1) {
    if (kind[i] !== 'heading') continue;
    while (open.length && open.at(-1).level >= info[i].level) open.pop();
    open.push(info[i]);
  }
  if (open.some((heading) => retiredHeading(heading.text))) return true;

  let start = -1;
  for (let i = a - 1; i < b; i += 1) {
    if (kind[i] === 'heading' && retiredHeading(info[i].text)) return true;
    if (kind[i] === 'text' && retiredLine(lines, i)) return true;
    if (start < 0 && kind[i] !== 'blank') start = i;
  }
  return start >= 0 && annotatedAbove(lines, kind, info, start);
}
