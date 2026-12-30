import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { inspect } from 'node:util';
import { evaluate, validateChecks } from '../src/evaluate.mjs';

const report = [
  '## 주간 인수인계',
  '환불 지연 3건을 먼저 확인했습니다.',
  '접근성 문제는 다음 주에 다룹니다.',
  '환불 지연 담당자는 미정입니다.',
  '검토 완료',
].join('\n');

const passed = { ok: true, failures: [] };
const failed = (...failures) => ({ ok: false, failures });

test('모든 규칙을 만족하면 통과한다', () => {
  assert.deepEqual(evaluate({
    startsWith: '## 주간 인수인계',
    endsWith: '검토 완료',
    includes: ['환불 지연', '접근성'],
    excludes: ['배포 완료'],
    before: [['환불 지연', '접근성'], ['접근성', '검토 완료']],
  }, report), passed);
});

test('각 규칙은 단독으로도 실패를 잡고 위치만 알린다', () => {
  assert.deepEqual(evaluate({ startsWith: '환불' }, report), failed('startsWith'));
  assert.deepEqual(evaluate({ endsWith: '미정입니다.' }, report), failed('endsWith'));
  assert.deepEqual(evaluate({ includes: ['환불', '재고', '접근성', '쿠폰'] }, report), failed('includes[1]', 'includes[3]'));
  assert.deepEqual(evaluate({ excludes: ['재고', '미정'] }, report), failed('excludes[1]'));
});

test('여러 규칙이 어긋나면 전부 모아서 알린다', () => {
  assert.deepEqual(evaluate({
    before: [['접근성', '환불']], excludes: ['환불'], includes: ['재고'], endsWith: '끝', startsWith: '요약',
  }, report), failed('startsWith', 'endsWith', 'includes[0]', 'excludes[0]', 'before[0]'));
});

test('before는 첫 등장 순서를 비교한다', () => {
  // '환불 지연'은 '접근성' 뒤에도 다시 나온다.
  assert.deepEqual(evaluate({ before: [['환불 지연', '접근성']] }, report), passed);
  assert.deepEqual(evaluate({ before: [['접근성', '환불 지연']] }, report), failed('before[0]'));
  assert.deepEqual(evaluate({ before: [['나', '가']] }, '가 나 가 나'), failed('before[0]'));
  assert.deepEqual(evaluate({ before: [['환불', '환불']] }, '환불 환불'), failed('before[0]'));
});

test('before는 한쪽이라도 없으면 실패한다', () => {
  for (const items of [['재고', '환불'], ['환불', '재고'], ['재고', '쿠폰']]) {
    assert.deepEqual(evaluate({ before: [['환불', '접근성'], items] }, report), failed('before[1]'));
  }
});

test('출력의 앞뒤 공백과 줄바꿈 방식은 결과를 바꾸지 않는다', () => {
  const checks = { startsWith: '요약\n환불', endsWith: '접근성\n끝', includes: ['환불\n접근성'] };
  for (const newline of ['\n', '\r\n', '\r']) {
    const output = ['', ' \t요약', '환불', '접근성', '끝 ', '', ''].join(newline);
    assert.deepEqual(evaluate(checks, output), passed);
  }
  const windows = { startsWith: '\r\n 요약\r\n환불', endsWith: '접근성\r끝 \r\n', includes: ['환불\r\n접근성'] };
  assert.deepEqual(evaluate(windows, '요약\n환불\n접근성\n끝'), passed);
});

test('본문 안쪽 공백과 규칙의 의미 있는 공백은 그대로 비교한다', () => {
  assert.deepEqual(evaluate({ includes: ['환불 지연'] }, '환불  지연'), failed('includes[0]'));
  assert.deepEqual(evaluate({ includes: ['환불 지연'] }, '환불\n지연'), failed('includes[0]'));
  assert.deepEqual(evaluate({ startsWith: '# ' }, '# 제목'), passed);
  assert.deepEqual(evaluate({ startsWith: '# ' }, '## 제목'), failed('startsWith'));
});

test('대소문자를 구분한다', () => {
  assert.deepEqual(evaluate({ includes: ['API 점검'] }, 'API 점검 완료'), passed);
  assert.deepEqual(evaluate({ includes: ['api 점검'] }, 'API 점검 완료'), failed('includes[0]'));
  assert.deepEqual(evaluate({ excludes: ['TODO'] }, 'todo 정리'), passed);
});

test('자모가 분리된 한글도 같은 문구로 본다', () => {
  const split = '배포 완료'.normalize('NFD');
  assert.notEqual(split, '배포 완료');
  assert.deepEqual(evaluate({ excludes: ['배포 완료'] }, split), failed('excludes[0]'));
  assert.deepEqual(evaluate({ includes: [split] }, '배포 완료'), passed);
});

test('빈 출력은 excludes만 있어도 통과하지 못한다', () => {
  for (const output of ['', ' ', '\r\n\t\n', '\u00a0\u3000', '\ufeff', '\u200b\n\u200d', '\0']) {
    assert.deepEqual(evaluate({ excludes: ['금지'] }, output), failed('output'));
  }
});

test('문자열이 아닌 출력은 오류다', () => {
  for (const output of [undefined, null, 0, ['환불'], { text: '환불' }, new String('환불')]) {
    assert.throws(() => evaluate({ includes: ['환불'] }, output), /^Error: Output must be a string\.$/);
  }
});

test('잘못된 규칙은 두 함수 모두 거부한다', () => {
  const invalid = [
    undefined, null, '환불', 1, true, [], ['환불'], () => {}, {}, new Map([['includes', ['환불']]]),
    Object.create({ includes: ['환불'] }),
    { startsWith: '' }, { startsWith: ' \r\n\t' }, { startsWith: undefined }, { startsWith: null }, { startsWith: ['환불'] },
    { endsWith: '' }, { endsWith: '\u3000' }, { endsWith: '\u200b' }, { endsWith: 1 },
    { includes: '환불' }, { includes: [] }, { includes: [''] }, { includes: ['환불', ' '] }, { includes: [1] },
    { includes: Array(1) }, { includes: null }, { includes: { 0: '환불', length: 1 } },
    { excludes: '환불' }, { excludes: [] }, { excludes: ['\n'] }, { excludes: [['환불']] },
    { before: [] }, { before: ['환불', '접근성'] }, { before: [[]] }, { before: [['환불']] }, { before: '환불' },
    { before: [['환불', '접근성', '재고']] }, { before: [['환불', ' ']] }, { before: [['', '환불']] },
    { before: [['환불', 1]] }, { before: [Array(2)] },
    // 유효한 규칙이 함께 있어도 나머지를 조용히 넘기지 않는다.
    { includes: ['환불'], excludes: [] }, { includes: ['환불'], endsWith: ' ' },
    { includes: ['환불'], matches: ['환불'] }, { includes: ['환불'], Includes: ['환불'] },
    { includes: ['환불'], toString: ['환불'] }, { includes: ['환불'], [Symbol('환불')]: 1 },
    JSON.parse('{"includes":["환불"],"__proto__":{"excludes":["접근성"]}}'),
  ];
  for (const checks of invalid) {
    assert.throws(() => validateChecks(checks), Error, inspect(checks));
    assert.throws(() => evaluate(checks, report), Error, inspect(checks));
  }
});

test('규칙 크기는 한도까지만 허용한다', () => {
  const longest = '가'.repeat(500), most = Array(20).fill('환불');
  validateChecks({ startsWith: longest, endsWith: longest, includes: most, excludes: most, before: most.map(x => [x, longest]) });
  const long = longest + '가', many = [...most, '환불'];
  for (const checks of [
    { startsWith: long }, { endsWith: long }, { includes: [long] }, { excludes: [long] }, { before: [['환불', long]] },
    { includes: many }, { excludes: many }, { before: many.map(x => [x, '접근성']) },
  ]) assert.throws(() => validateChecks(checks), /exceeds/);
});

test('빈 출력보다 잘못된 규칙을 먼저 알린다', () => {
  assert.throws(() => evaluate({}, ''), /at least one check/);
});

test('입력을 바꾸지 않고 반복해도 같은 결과를 낸다', () => {
  const checks = Object.freeze({
    startsWith: ' ## ', includes: Object.freeze(['환불\r\n']), before: Object.freeze([Object.freeze(['환불', '재고'])]),
  });
  const copy = structuredClone(checks);
  const first = evaluate(checks, report);
  assert.deepEqual(first, failed('includes[0]', 'before[0]'));
  first.failures.push('변조');
  assert.deepEqual(evaluate(checks, report), failed('includes[0]', 'before[0]'));
  assert.deepEqual(checks, copy);
});

const privateFixture = '합성비밀-7391';

test('실패 결과와 오류에 본문이나 정답이 섞이지 않는다', () => {
  const result = evaluate({
    startsWith: privateFixture, endsWith: privateFixture, includes: [privateFixture + '-정답'], excludes: [privateFixture], before: [[privateFixture, '없음']],
  }, '본문 ' + privateFixture + ' 본문');
  assert.deepEqual(result, failed('startsWith', 'endsWith', 'includes[0]', 'excludes[0]', 'before[0]'));
  assert(!inspect(result, { depth: null, showHidden: true }).includes(privateFixture));

  const long = privateFixture.repeat(100);
  for (const [checks, output] of [
    [privateFixture, report], [[privateFixture], report], [{ [privateFixture]: 1 }, report], [{ [Symbol(privateFixture)]: 1 }, report],
    [{ startsWith: [privateFixture] }, report], [{ startsWith: long }, report], [{ includes: privateFixture }, report],
    [{ includes: [privateFixture, ' '] }, report], [{ includes: Array(21).fill(privateFixture) }, report],
    [{ before: [[privateFixture]] }, report], [{ before: [[privateFixture, { privateFixture }]] }, report],
    [{ includes: [privateFixture] }, { privateFixture }], [{ includes: [privateFixture] }, [privateFixture]],
  ]) {
    assert.throws(() => evaluate(checks, output), error => {
      assert(!inspect(error, { depth: null, showHidden: true }).includes(privateFixture));
      return true;
    });
  }
});

test('통과·실패·오류 어느 경우에도 로그를 남기지 않는다', () => {
  const script = `
    import { evaluate } from ${JSON.stringify(new URL('../src/evaluate.mjs', import.meta.url).href)};
    const privateFixture = process.argv[1];
    if (!evaluate({ includes: [privateFixture] }, privateFixture).ok) process.exit(3);
    if (evaluate({ excludes: [privateFixture] }, privateFixture).ok) process.exit(4);
    try { evaluate({ [privateFixture]: privateFixture }, privateFixture); process.exit(5); } catch {}
  `;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script, privateFixture], { env: {}, encoding: 'utf8' });
  assert.deepEqual([child.status, child.stdout, child.stderr], [0, '', '']);
});
