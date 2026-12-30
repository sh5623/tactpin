const maxText = 500;
const maxItems = 20;

// Compose Hangul too. Otherwise a decomposed phrase slips past an exclusion.
const normalize = text => text.replace(/\r\n?/g, '\n').normalize('NFC');
const blank = text => !/[^\s\p{Cc}\p{Cf}]/u.test(text);

// Errors name the position of a bad rule, never its content.
function phrase(value, name) {
  if (typeof value !== 'string') throw Error(name + ' must be a string.');
  if (value.length > maxText) throw Error(name + ' exceeds ' + maxText + ' characters.');
  if (blank(value)) throw Error(name + ' must not be blank.');
  return normalize(value);
}

function pair(value, name) {
  if (!Array.isArray(value) || value.length !== 2) throw Error(name + ' must be a pair of strings.');
  return [phrase(value[0], name + '[0]'), phrase(value[1], name + '[1]')];
}

function list(value, name, read) {
  if (!Array.isArray(value) || !value.length) throw Error(name + ' must be a non-empty array.');
  if (value.length > maxItems) throw Error(name + ' exceeds ' + maxItems + ' items.');
  return Array.from(value, (item, i) => read(item, name + '[' + i + ']'));
}

// The output is trimmed, so trim a rule only on the edge it is anchored to.
// Other whitespace is literal: '# ' must not match '## '.
const readers = {
  startsWith: (value, name) => phrase(value, name).trimStart(),
  endsWith: (value, name) => phrase(value, name).trimEnd(),
  includes: (value, name) => list(value, name, phrase),
  excludes: (value, name) => list(value, name, phrase),
  before: (value, name) => list(value, name, pair),
};

export function validateChecks(checks) {
  if (checks === null || typeof checks !== 'object' || Array.isArray(checks)) throw Error('Checks must be an object.');
  const names = Reflect.ownKeys(checks);
  if (!names.length) throw Error('Supply at least one check.');
  if (!names.every(name => Object.hasOwn(readers, name))) {
    throw Error('Unknown check option. Use only: ' + Object.keys(readers).join(', ') + '.');
  }
  return Object.fromEntries(names.map(name => [name, readers[name](checks[name], name)]));
}

export function evaluate(checks, output) {
  const { startsWith, endsWith, includes = [], excludes = [], before = [] } = validateChecks(checks);
  if (typeof output !== 'string') throw Error('Output must be a string.');
  const text = normalize(output).trim();
  // Nothing to inspect. An exclusion alone would otherwise pass.
  if (blank(text)) return { ok: false, failures: ['output'] };

  const failures = [];
  if (startsWith !== undefined && !text.startsWith(startsWith)) failures.push('startsWith');
  if (endsWith !== undefined && !text.endsWith(endsWith)) failures.push('endsWith');
  includes.forEach((item, i) => { if (!text.includes(item)) failures.push('includes[' + i + ']'); });
  excludes.forEach((item, i) => { if (text.includes(item)) failures.push('excludes[' + i + ']'); });
  before.forEach(([first, second], i) => {
    const start = text.indexOf(first);
    // A missing second phrase is -1, which also fails this comparison.
    if (start === -1 || text.indexOf(second) <= start) failures.push('before[' + i + ']');
  });
  return { ok: !failures.length, failures };
}
