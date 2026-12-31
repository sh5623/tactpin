// Navigation can name approved evidence. It never creates a grant, chooses a
// recipient, or makes an imported file's path or title public.
import { checkPreference, validId } from './projects.mjs';
import { secretsIn } from './transfer.mjs';
import { formatReadings } from './live.mjs';

const limit = 3000;
// Leave room for longer translations and small additions to real startup
// guides. Never trade away a required condition just to meet the soft goal.
const target = 2600;
const bytes = (s) => Buffer.byteLength(s, 'utf8');
const object = (v) => v && typeof v === 'object' && !Array.isArray(v);
const only = (v, fields) => object(v) && Object.keys(v).every((k) => fields.includes(k));
const join = (...parts) => parts.filter(Boolean).join('\n\n');
const sameKey = (g, row) => g.library === row.library && g.key === row.key;

function clean(text, max) {
  if (
    typeof text !== 'string' ||
    !text.trim() ||
    text.length > max ||
    /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u.test(text) ||
    /(?:^|[\s"'\x60=:(])(?:\/|~\/|\$\{?HOME\b|[a-z]:[\\/])/i.test(text) ||
    /[<>]/.test(text) ||
    secretsIn([text]).length
  ) {
    throw Error('Use a short, single line without private paths or credentials.');
  }
  const value = text.trim().normalize();
  checkPreference(value);
  return value;
}

function isAvailable(state, work, item, configuring = false) {
  if (item.live !== undefined) {
    const matching = (row) =>
      row.work === work && row.id === item.live && ['choice', 'reference'].includes(row.kind);
    if (!state.live?.some(matching)) return false;
    return configuring || state.readings?.some((row) => matching(row) && !row.unavailable);
  }
  return state.grants.some((g) => g.work === work && sameKey(g, item));
}

function destination(state, work, item) {
  if (!only(item, ['task', 'title', 'live', 'library', 'key']))
    throw Error('Expected a task, title and one source.');
  const row = { task: clean(item.task, 96), title: clean(item.title, 120) };
  if (validId(item.live) && item.library === undefined && item.key === undefined) row.live = item.live;
  else if (
    item.live === undefined &&
    validId(item.library) &&
    typeof item.key === 'string' &&
    /^\d{4,16}$/.test(item.key)
  ) {
    row.library = item.library;
    row.key = item.key;
  } else throw Error('Use a published library and key, or one registered live ID.');
  if (!isAvailable(state, work, row, true)) throw Error('Choose an approved source in this work.');
  return row;
}

function list(values, maximum) {
  if (!Array.isArray(values) || values.length > maximum) throw Error('Expected a bounded list of guide entries.');
  return values;
}

// Full replacement is intentional. Show the previous version alongside the
// new one so removal of a required condition is visible before confirmation.
export function setGuide(state, input) {
  const { work, items = [], required = [], requiredRules = [] } = input;
  if (
    !validId(work) ||
    !state.works.some((row) => row.id === work) ||
    !only(input, ['work', 'items', 'required', 'requiredRules', 'revoke'])
  )
    throw Error('Select one work and configure its guide as the owner.');
  const guides = (state.guides ??= []);
  const index = guides.findIndex((g) => g.work === work);
  const previous = guides[index] ?? null;
  if (input.revoke === true) {
    if (!previous || !only(input, ['work', 'revoke'])) throw Error('Choose one existing guide to revoke.');
    guides.splice(index, 1);
    return { work, previous, revoked: true };
  }
  if (input.revoke !== undefined || !(items?.length || required?.length || requiredRules?.length))
    throw Error('Provide guide entries or explicitly revoke an existing guide.');
  const next = {
    work,
    items: list(items, 64).map((item) => destination(state, work, item)),
    required: list(required, 32).map((line) => clean(line, 800)),
    requiredRules: list(requiredRules, 64).map((id) => {
      const rule = state.rules.find((r) => r.id === id && r.works.includes(work));
      if (!rule?.active || (rule.expiry && !(Date.parse(rule.expiry) > Date.now())))
        throw Error('Choose an active rule for this work.');
      return id;
    }),
  };
  const pairs = next.items.map((item) => JSON.stringify([item.task, address(item)]));
  for (const rows of [pairs, next.required, next.requiredRules])
    if (rows.length !== new Set(rows).size) throw Error('Remove duplicated guide entries.');
  if (previous) guides[index] = next;
  else guides.push(next);
  const rules = next.requiredRules.map((id) => {
    const { topic, revision, text } = state.rules.find((r) => r.id === id);
    return { id, topic, revision, text };
  });
  return { ...next, previous, rules };
}

const address = (row) => (row.live ? '@live/' + row.live : row.library + '/' + row.key);
const rowText = (item, ko, compact = false) =>
  item.unavailable
    ? '- ' +
      item.task +
      ' → ' +
      (ko ? '자료 없음. 이 작업은 확인 전까지 보류.' : 'Unavailable. Pause this task for review.')
    : '- ' + item.task + ' → ' + (compact ? '' : item.title + ' ') + '[' + address(item) + ']';
const readHow = (work, ko) =>
  (ko
    ? '해당 업무 전 tactpin_sources 또는 연결된 CLI의 sources로 조회하세요.'
    : 'Before the matching task, read via tactpin_sources or the connected CLI sources command.') +
  ' work=' +
  work +
  ' [library/key]';
const requiredLabel = (ko) => (ko ? '필수 조건' : 'Required conditions');
const requiredText = (clauses, ko) =>
  clauses.length ? [requiredLabel(ko), ...clauses.map((line) => '- ' + line)].join('\n') : '';
const stop = (ko) =>
  ko
    ? '중지. 필수 조건을 확인할 수 없습니다. 담당자의 확인 전에는 진행하지 마세요.'
    : 'Stop. Required guidance is unavailable. Do not proceed until the owner confirms it.';

// Re-evaluate every lookup, including after withdrawal, expiry or restore.
// Stale references retain only the task label and a stop notice.
export function guideFor(state, work, rules) {
  const guide = state.guides?.find((row) => row.work === work);
  if (!guide) return null;
  const ko = state.lang === 'ko';
  const items = guide.items.map((item) => {
    const { task, title, library, key, live } = item;
    if (!isAvailable(state, work, item)) return { task, unavailable: true };
    return live ? { task, title, live } : { task, title, library, key };
  });
  const selected = rules.filter((r) => guide.requiredRules.includes(r.id));
  const missingRules = guide.requiredRules.length - selected.length;
  const missingItems = items.filter((item) => item.unavailable).length;
  const blocked = missingRules > 0;
  const text = join(
    blocked && stop(ko),
    requiredText(guide.required, ko),
    selected.length && (ko ? '필수 규칙 · ' : 'Required rules · ') + selected.map((r) => r.topic).join(', '),
    items.length && [readHow(work, ko), ...items.map((row) => rowText(row, ko))].join('\n'),
  );
  return {
    work,
    items,
    required: [...guide.required],
    requiredRules: selected.map((r) => r.id),
    blocked,
    missingRules,
    missingItems,
    text,
  };
}

export const composeBriefText = (guide, body) => join(guide?.text, body);

const formatRule = (r) =>
  '- ' + r.topic + ' · r' + r.revision + (r.expiry ? ' · expires ' + r.expiry : '') + '\n' + r.text;

function notice(work, ko, counts) {
  const labels = ko
    ? ['필수 조건', '규칙', '참고', '최신 자료', '목차', '제목']
    : ['conditions', 'rules', 'sources', 'live', 'tasks', 'titles'];
  const values = [
    counts.omittedRequired,
    counts.omittedRules,
    counts.omittedReferences,
    counts.omittedLive,
    counts.omittedItems,
    counts.omittedTitles,
  ];
  const summary = labels.map((label, i) => label + ' ' + values[i]).join(', ');
  return ko
    ? '생략 · ' +
        summary +
        '. 진행 전 tactpin_context 또는 CLI context로 전체를 읽으세요. work=' +
        work +
        '. 조회 실패 시 중지하세요.'
    : 'Omitted · ' +
        summary +
        '. Read tactpin_context or CLI context for work "' +
        work +
        '" before proceeding. Stop if unavailable.';
}

// Keep the entire first line, required text and navigation together. Count
// only whole delivered entries. Never cut the tail of a UTF-8 statement.
export function renderBrief(ctx, lang = 'en', reader = '') {
  const { work, revision, guide, rules = [], references = [], live = [] } = ctx;
  const ko = lang === 'ko';
  const items = guide?.items ?? [];
  const missingItems = guide?.missingItems ?? 0;
  const missingRules = guide?.missingRules ?? 0;
  const missingLive = live.filter((row) => row.unavailable).length;
  const blocked =
    !!ctx.blocked || !!guide?.blocked || live.some((row) => row.kind === 'choice' && row.unavailable);
  const banner =
    'Tactpin · ' +
    work +
    ' · ' +
    revision +
    '\n' +
    (ko ? '업무 지침은 실행 권한을 부여하지 않습니다.' : 'Local guidance never grants action permissions.');
  // Only an authenticated hook (or an owner probe) supplies this command.
  // Nothing is interpolated from knowledge, notes or profile paths.
  const hint = reader && (ko
    ? '현재 폴더에서 전체 조회. 참고 하나만 열 때는 아래 명령 끝에 대괄호 없이 library/key를 붙이세요.'
    : 'Read the full brief here. For one source, append its library/key without brackets.');
  const header = join(banner, reader && hint + '\n' + reader);
  const budget = reader ? target : limit;
  const mapped = new Set(items.filter((i) => !i.unavailable && !i.live).map(address));
  const others = references.filter((ref) => !mapped.has(address(ref)));
  const sourceList = (refs) => (ko ? '참고 · ' : 'Sources · ') + refs.map(address).join(', ');
  const full = join(
    header,
    blocked && !guide?.blocked && stop(ko),
    ctx.text,
    others.length && [!items.length && readHow(work, ko), sourceList(others)].filter(Boolean).join('\n'),
  );
  const fullBytes = bytes(full);
  const result = (text, extra = {}) => ({
    text,
    diagnostics: {
      limit,
      target: budget,
      bytes: bytes(text),
      remaining: limit - bytes(text),
      fullBytes,
      blocked,
      missingItems,
      missingRules,
      missingLive,
      compact: false,
      omittedRules: 0,
      omittedReferences: 0,
      omittedLive: 0,
      omittedItems: 0,
      omittedTitles: 0,
      omittedRequired: 0,
      ...extra,
    },
  });
  if (fullBytes <= budget) return result(full);

  const clauses = guide?.required ?? [];
  const required = rules.filter((r) => guide?.requiredRules.includes(r.id));
  const counts = {
    omittedRules: rules.length,
    omittedReferences: references.length,
    omittedLive: live.length,
    omittedItems: items.length,
    omittedTitles: 0,
    omittedRequired: clauses.length,
  };
  const worst = notice(work, ko, { ...counts, omittedTitles: items.length });
  const fixed = join(
    header,
    blocked && stop(ko),
    requiredText(clauses, ko),
    required.length && [requiredLabel(ko), ...required.map(formatRule)].join('\n'),
  );
  const mandatoryBytes = bytes(join(fixed, worst));
  if (mandatoryBytes > limit) {
    // If the complete guide fits, no failure or omission notice is needed.
    if (fullBytes <= limit) return result(full);
    // A partial prohibition can invert its meaning. Fall back to a stop,
    // including the work ID and exact retrieval method.
    return result(join(header, stop(ko), notice(work, ko, counts)), { ...counts, blocked: true });
  }
  counts.omittedRequired = 0;
  counts.omittedRules -= required.length;

  // Reserve the largest possible notice up front, including shortened titles.
  let room = Math.max(budget, mandatoryBytes) - mandatoryBytes;
  const sections = [fixed];
  function add(text) {
    const cost = bytes(text) + 2;
    if (cost > room) return false;
    sections.push(text);
    room -= cost;
    return true;
  }
  const how = readHow(work, ko);
  const showMap = (items.length || others.length) && add(how);
  let compact = false;
  const unseen = new Set(references.map(address));
  if (showMap) {
    compact = items.reduce((n, row) => n + bytes(rowText(row, ko)) + 2, 0) > room;
    for (const row of items) {
      if (!add(rowText(row, ko, compact))) continue;
      counts.omittedItems--;
      if (row.unavailable) continue;
      if (compact) counts.omittedTitles++;
      if (!row.live && unseen.delete(address(row))) counts.omittedReferences--;
    }
  }
  // A long evidence block must not crowd out every approved choice.
  const includeLive = (row) => {
    if (add(formatReadings([row]))) counts.omittedLive--;
  };
  for (const row of live) if (row.kind === 'choice') includeLive(row);
  for (const rule of rules) {
    if (!guide?.requiredRules.includes(rule.id) && add(formatRule(rule))) counts.omittedRules--;
  }
  for (const row of live) if (row.kind !== 'choice') includeLive(row);
  if (showMap && others.length) {
    // Make the remaining references useful even if only a few whole keys fit.
    const visible = [];
    let left = room - bytes(sourceList([])) - 2;
    for (const ref of others) {
      const cost = bytes(address(ref)) + (visible.length ? 2 : 0);
      if (cost > left) break;
      visible.push(ref);
      left -= cost;
    }
    if (visible.length && add(sourceList(visible))) counts.omittedReferences -= visible.length;
  }
  const trimmed = Object.values(counts).some(Boolean);
  return result(join(...sections, trimmed && notice(work, ko, counts)), { ...counts, compact });
}
