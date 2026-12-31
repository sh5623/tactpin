import test from 'node:test';
import assert from 'node:assert/strict';
import { alignRanges } from '../src/align.mjs';

const doc = (...lines) => lines.join('\n');
const pick = (text, ranges) => ranges.map(({ first, last }) => text.split('\n').slice(first - 1, last));

test('unchanged text keeps every range and returns new objects', () => {
  const text = doc('# Title', '', 'Keep this line.', 'And this one.', '', 'Tail.');
  const ranges = Object.freeze([Object.freeze({ first: 3, last: 4 }), Object.freeze({ first: 6, last: 6 })]);
  const aligned = alignRanges(text, text, ranges);
  assert.deepEqual(aligned, [{ first: 3, last: 4 }, { first: 6, last: 6 }]);
  assert.notEqual(aligned[0], ranges[0]);
});

test('disjoint edits above, between and below move the ranges without widening them', () => {
  const before = doc(
    '# Notes', '', 'Intro paragraph.', '', 'Reviewed A1.', 'Reviewed A2.', '',
    'Middle paragraph.', '', 'Reviewed B.', '', 'Closing paragraph.',
  );
  const after = doc(
    '# Notes', '', 'New first paragraph.', '', 'Intro paragraph, reworded.', '', 'Reviewed A1.', 'Reviewed A2.', '',
    'Reviewed B.', '', 'Closing paragraph.', 'One more line.',
  );
  const ranges = [{ first: 5, last: 6 }, { first: 10, last: 10 }];
  const aligned = alignRanges(before, after, ranges);
  assert.deepEqual(aligned, [{ first: 7, last: 8 }, { first: 10, last: 10 }]);
  assert.deepEqual(pick(after, aligned), pick(before, ranges));
});

test('Korean excerpts survive edits to other Korean paragraphs', () => {
  const before = doc(
    '# 주간 보고', '', '보고 순서: 결과, 근거, 다음 단계.', '',
    '배포 전에 반드시 확인을 받는다.', '외부 전송은 하지 않는다.', '', '메모: 빌드 도구는 npm.',
  );
  const after = doc(
    '# 주간 보고', '', '새 안내: 요약은 세 줄로.', '', '보고 순서: 결과, 근거, 다음 단계.', '',
    '배포 전에 반드시 확인을 받는다.', '외부 전송은 하지 않는다.', '', '메모: 빌드 도구는 pnpm으로 바뀜.',
  );
  const aligned = alignRanges(before, after, [{ first: 3, last: 3 }, { first: 5, last: 6 }]);
  assert.deepEqual(aligned, [{ first: 5, last: 5 }, { first: 7, last: 8 }]);
  assert.deepEqual(pick(after, aligned), [
    ['보고 순서: 결과, 근거, 다음 단계.'],
    ['배포 전에 반드시 확인을 받는다.', '외부 전송은 하지 않는다.'],
  ]);
});

test('a reviewed line that changed, even by spacing or Unicode form, is refused', () => {
  const before = doc('머리말', '외부 전송은 하지 않는다.', '맺음말');
  const ranges = [{ first: 2, last: 2 }];
  assert.equal(alignRanges(before, doc('머리말', '외부 전송은 한다.', '맺음말'), ranges), null);
  assert.equal(alignRanges(before, doc('머리말', '외부 전송은 하지 않는다. ', '맺음말'), ranges), null);
  assert.notEqual(before.normalize('NFD'), before);
  assert.equal(alignRanges(before, before.normalize('NFD'), ranges), null);
});

test('an inserted or removed line inside a reviewed fragment is refused, never absorbed', () => {
  const before = doc('a', 'Reviewed 1.', 'Reviewed 2.', 'Reviewed 3.', 'z');
  const ranges = [{ first: 2, last: 4 }];
  assert.equal(alignRanges(before, doc('a', 'Reviewed 1.', 'Inserted.', 'Reviewed 2.', 'Reviewed 3.', 'z'), ranges), null);
  assert.equal(alignRanges(before, doc('a', 'Reviewed 1.', 'Reviewed 3.', 'z'), ranges), null);
  const around = doc('Inserted.', 'a', 'Reviewed 1.', 'Reviewed 2.', 'Reviewed 3.', 'Inserted.', 'z');
  assert.deepEqual(alignRanges(before, around, ranges), [{ first: 3, last: 5 }]);
});

test('a fragment repeated in either version is ambiguous and refused', () => {
  const once = doc('intro', 'Same rule.', 'outro');
  const twice = doc('intro', 'Same rule.', 'middle', 'Same rule.', 'outro');
  assert.equal(alignRanges(twice, once, [{ first: 2, last: 2 }]), null);
  assert.equal(alignRanges(once, twice, [{ first: 2, last: 2 }]), null);
  assert.equal(alignRanges(twice, twice, [{ first: 2, last: 2 }, { first: 4, last: 4 }]), null);
  assert.equal(alignRanges(doc('x', 'x', 'x'), doc('x', 'x', 'x'), [{ first: 1, last: 2 }]), null);
});

test('fragments that swap places or would overlap are refused', () => {
  const before = doc('First block.', '', 'Second block.');
  const ranges = [{ first: 1, last: 1 }, { first: 3, last: 3 }];
  assert.equal(alignRanges(before, doc('Second block.', '', 'First block.'), ranges), null);
  const shared = doc('x', 'y', '-', 'y', 'z');
  assert.equal(alignRanges(shared, doc('x', 'y', 'z'), [{ first: 1, last: 2 }, { first: 4, last: 5 }]), null);
});

test('adjacent ranges stay separate when text is inserted between them', () => {
  const before = doc('One.', 'Two.', 'Three.');
  const after = doc('One.', 'Between.', 'Two.', 'Three.');
  const aligned = alignRanges(before, after, [{ first: 1, last: 1 }, { first: 2, last: 3 }]);
  assert.deepEqual(aligned, [{ first: 1, last: 1 }, { first: 3, last: 4 }]);
});

test('malformed input is refused', () => {
  const text = doc('One.', 'Two.', 'Three.');
  const bad = [
    undefined, null, 'ranges', {}, [], [null], [[1, 2]], [{}], [{ first: 1 }],
    [{ first: 0, last: 1 }], [{ first: 2, last: 1 }], [{ first: 1, last: 4 }],
    [{ first: 1.5, last: 2 }], [{ first: '1', last: '2' }], [{ first: 1, last: Infinity }],
    [{ first: 2, last: 2 }, { first: 1, last: 1 }], [{ first: 1, last: 2 }, { first: 2, last: 3 }],
    [{ first: 1, last: 1 }, { first: 1, last: 1 }],
  ];
  for (const ranges of bad) assert.equal(alignRanges(text, text, ranges), null, JSON.stringify(ranges));
  assert.equal(alignRanges(undefined, text, [{ first: 1, last: 1 }]), null);
  assert.equal(alignRanges(text, 42, [{ first: 1, last: 1 }]), null);
  assert.equal(alignRanges(text.split('\n'), text, [{ first: 1, last: 1 }]), null);
});

test('blank-only fragments are refused while blank lines inside a fragment are kept', () => {
  const text = doc('Top.', '', '   ', 'Bottom.', '');
  assert.equal(alignRanges(text, text, [{ first: 2, last: 3 }]), null);
  assert.equal(alignRanges(text, text, [{ first: 5, last: 5 }]), null);
  assert.equal(alignRanges('', '', [{ first: 1, last: 1 }]), null);
  assert.deepEqual(alignRanges(text, text, [{ first: 1, last: 2 }]), [{ first: 1, last: 2 }]);
});

test('lines that look like object keys are ordinary text', () => {
  const before = doc('__proto__', 'constructor', 'toString');
  const after = doc('added', '__proto__', 'constructor', 'toString');
  assert.deepEqual(alignRanges(before, after, [{ first: 1, last: 3 }]), [{ first: 2, last: 4 }]);
});

test('a large repetitive document resolves by its distinctive line or is refused', () => {
  const filler = Array.from({ length: 20000 }, (_, i) => (i % 2 ? '' : '- item'));
  const before = doc(...filler, 'Reviewed and distinctive.', '- item', '');
  const after = doc('Added on top.', ...filler, 'Reviewed and distinctive.', '- item', '');
  assert.deepEqual(alignRanges(before, after, [{ first: 20001, last: 20002 }]), [{ first: 20002, last: 20003 }]);
  const run = doc(...Array.from({ length: 20000 }, () => 'x'), 'y');
  assert.equal(alignRanges(run, run, [{ first: 1, last: 10000 }]), null);
});
