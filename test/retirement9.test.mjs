import test from 'node:test';
import assert from 'node:assert/strict';
import { isRetired } from '../src/retirement.mjs';

const TICKS = '\x60'.repeat(3);
const doc = (...lines) => lines.join('\n');
const at = (body, text) => {
  const found = body.split('\n').indexOf(text);
  assert.notEqual(found, -1, text);
  return found + 1;
};
const retired = (body, from, to = from) => isRetired(body, at(body, from), at(body, to));

test('frontmatter status retires the whole note', () => {
  const statuses = ['status: deprecated', 'status: "Retired"', 'status: 폐기', '상태: 사용 중지', 'status: do-not-use', 'deprecated: true'];
  for (const status of statuses) {
    const body = doc('---', 'title: 보고 규칙', status, '---', '# 보고', '보고는 금요일에 한다.');
    assert.equal(retired(body, '보고는 금요일에 한다.'), true, status);
  }
  const live = doc('---', 'title: Deprecated API notes', 'status: active', '---', '보고는 금요일에 한다.');
  assert.equal(retired(live, '보고는 금요일에 한다.'), false);
  const later = doc('보고는 금요일에 한다.', '', '---', 'status: deprecated', '---', '', '승인은 월요일에 받는다.');
  assert.equal(retired(later, '승인은 월요일에 받는다.'), false);
});

test('a marked heading retires its own section and everything nested in it', () => {
  const body = doc(
    '# 운영 노트', '', '## 이전 보고 순서 (폐기)', '', '결과보다 근거를 먼저 쓴다.', '', '### 세부', '', '근거는 세 줄로 쓴다.', '',
    '## 현재 보고 순서', '', '결과, 근거, 다음 단계 순서로 쓴다.',
  );
  assert.equal(retired(body, '## 이전 보고 순서 (폐기)'), true);
  assert.equal(retired(body, '결과보다 근거를 먼저 쓴다.'), true);
  assert.equal(retired(body, '근거는 세 줄로 쓴다.'), true);
  assert.equal(retired(body, '결과, 근거, 다음 단계 순서로 쓴다.'), false);
  assert.equal(retired(body, '# 운영 노트', '결과, 근거, 다음 단계 순서로 쓴다.'), true);
});

test('heading marks are read in Korean and English, and only as marks', () => {
  const marked = [
    '## 폐기', '## 폐기된 규칙', '## [폐기] 이전 규칙', '## 사용 중지', '## Deprecated', '## Old flow [DEPRECATED]',
    '## Retired: Friday reports', '## Do not use', '### Legacy steps (do not use) ###',
  ];
  for (const heading of marked) assert.equal(retired(doc(heading, '', 'Body line.'), 'Body line.'), true, heading);
  const ordinary = [
    '## 폐기물 관리', '## 문서 폐기 절차', '## Deprecated APIs', '## Do not use tabs',
    '## Retired employees and access', '## 사용 중지된 계정 처리',
  ];
  for (const heading of ordinary) assert.equal(retired(doc(heading, '', 'Body line.'), 'Body line.'), false, heading);
});

test('fenced code and rules do not change the heading structure', () => {
  const body = doc(
    '# Guide', '', TICKS + 'sh', '# deprecated', '## 폐기', 'echo run', TICKS, '', 'Live after code.', '',
    '## 폐기', '', 'Old rule.', '---', 'Still under the retired heading.', '',
    'Replacement', '===', '', 'Fresh rule.',
  );
  assert.equal(retired(body, 'Live after code.'), false);
  assert.equal(retired(body, 'echo run'), false);
  assert.equal(retired(body, 'Old rule.'), true);
  assert.equal(retired(body, 'Still under the retired heading.'), true);
  assert.equal(retired(body, 'Fresh rule.'), false);
});

test('every named marker works as an annotation line above the passage', () => {
  const marks = [
    '폐기', '아래 줄은 폐기', '아래는 폐기', '사용 중지', 'Deprecated', 'Retired.', 'DO NOT USE', '**폐기** (2026-11-02)',
    '2026년 11월 2일부터 사용 중지', 'The following is deprecated:', '(retired since 2026-10)',
  ];
  for (const mark of marks)
    assert.equal(retired(doc('머리말.', '', mark, '', '보고는 금요일에 한다.'), '보고는 금요일에 한다.'), true, mark);
  const prose = ['폐기 예정', '폐기 여부는 다음 주에 정한다.', 'Nothing here is deprecated yet.', 'Do not use this without review.'];
  for (const line of prose)
    assert.equal(retired(doc('머리말.', '', line, '', '보고는 금요일에 한다.'), '보고는 금요일에 한다.'), false, line);
});

test('an annotation directly above a block retires that block only', () => {
  const body = doc(
    '# 규칙', '', '아래 줄은 폐기', '보고는 금요일에 한다.', '승인은 팀장에게 받는다.', '',
    '회의록은 당일에 올린다.', '',
    '아래는 폐기합니다.', '', '- 배포는 수동으로 한다.', '- 배포 전에 전화를 건다.', '',
    '> [!warning] 사용 중지', '> 2026-11부터 쓰지 않는다.', '', '점검표는 종이로 낸다.', '',
    'DEPRECATED', '', '~~~', 'make legacy', '~~~', '', 'Use the new target.',
  );
  const covered = ['보고는 금요일에 한다.', '승인은 팀장에게 받는다.', '- 배포 전에 전화를 건다.', '점검표는 종이로 낸다.', 'make legacy'];
  for (const line of covered) assert.equal(retired(body, line), true, line);
  for (const line of ['회의록은 당일에 올린다.', 'Use the new target.']) assert.equal(retired(body, line), false, line);
});

test('list siblings are not annotations, but a marked parent item covers what it nests', () => {
  const states = doc('상태 값:', '- 승인', '- 폐기', '- 보류');
  assert.equal(retired(states, '- 보류'), false);
  assert.equal(retired(states, '상태 값:', '- 보류'), false);
  const nested = doc('- 폐기', '  - 보고는 금요일에 한다.', '- 승인은 월요일에 받는다.');
  assert.equal(retired(nested, '  - 보고는 금요일에 한다.'), true);
  assert.equal(retired(nested, '- 폐기', '  - 보고는 금요일에 한다.'), true);
  assert.equal(retired(nested, '- 승인은 월요일에 받는다.'), false);
});

test('marks on the selected lines themselves count at the edges of a line', () => {
  const marked = [
    '[폐기] 보고는 금요일에 한다.', '보고는 금요일에 한다. (폐기)', '보고는 금요일에 한다 #폐기', '폐기: 보고는 금요일에 한다.',
    '- Reports go out on Friday (deprecated since 2026-10)', 'DEPRECATED - reports go out on Friday',
    '~~Reports go out on Friday~~ [retired]', '<!-- do not use -->',
  ];
  for (const line of marked) assert.equal(retired(doc('머리말.', '', line, '', '맺음말.'), line), true, line);
  const mixed = doc('보고는 월요일에 한다.', '사용 중지', '보고는 금요일에 한다.');
  assert.equal(retired(mixed, '보고는 월요일에 한다.', '보고는 금요일에 한다.'), true);
  assert.equal(retired(mixed, '보고는 월요일에 한다.'), false);
});

test('ordinary prose that merely uses the words stays live', () => {
  const body = doc(
    '# 운영', '', '폐기물은 분리해서 배출한다.', '문서 폐기 절차는 보안팀에 문의한다.', '사용 중지된 계정은 30일 뒤 삭제한다.', '',
    'Do not use tabs for indentation.', 'Deprecated APIs must not be called from new code.', 'The retired engineer wrote this guide.', '',
    'Do not use:', '- tabs', '- trailing spaces', '',
    'Set the \x60deprecated\x60 flag when an endpoint is retired.',
  );
  // Only the list items taken without their "Do not use:" line are held back.
  body.split('\n').forEach((line, index) => {
    assert.equal(isRetired(body, index + 1, index + 1), index === 11 || index === 12, line);
  });
  assert.equal(retired(body, 'Do not use:', '- trailing spaces'), false);
  assert.equal(isRetired(body), false);
});

test('very long lines are judged without stalling', { timeout: 2000 }, () => {
  const long = [
    '# ' + ' '.repeat(60000) + 'x',
    'a' + '-'.repeat(60000) + 'b',
    '(폐기' + ' -'.repeat(30000),
    'do not use '.repeat(6000) + ':',
  ];
  const body = doc('---', 'status:' + ' '.repeat(60000) + 'x', '---', ...long, '', 'Plain line.');
  assert.equal(isRetired(body), false);
  assert.equal(retired(body, 'Plain line.'), false);
});

test('the range is validated like other excerpt ranges', () => {
  const body = doc('One.', 'Two.');
  for (const [first, last] of [[0, 1], [2, 1], [1, 3], [1.5, 2], ['1', 2]])
    assert.throws(() => isRetired(body, first, last), /valid line range/);
  assert.throws(() => isRetired(undefined, 1, 1), /note text/);
  assert.equal(isRetired(doc('# Deprecated', 'One.')), true);
  assert.equal(isRetired('', 1, 1), false);
});
