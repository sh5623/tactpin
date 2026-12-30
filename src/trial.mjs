import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { paths, planSpace } from './install.mjs';
import { workflow } from './workflow.mjs';

// A real, disposable review ledger and deterministic sample answers. No model or Git required.
export function trial({ lang = 'en', scope = 'project' } = {}) {
  if (!['project','once','reject'].includes(scope) || !['ko','en'].includes(lang)) {
    throw Error('Choose --scope project, once or reject and --lang ko or en.');
  }
  const tr = (en, ko) => lang === 'ko' ? ko : en;
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'tactpin-trial-')));
  try {
    const space = 'orders';
    const setup = planSpace({ home, id: space, lang });
    setup.apply(setup.preview.confirm);
    const run = (action, flags = {}, input) => workflow(action, { home, space, ...flags }, paths(home).brain, input);
    const orders = tr('Order failures', '주문 실패'), search = tr('Slow searches', '검색 지연');
    const correction = tr('Report order failures before slow searches.', '주문 실패를 검색 지연보다 먼저 보고해 줘.');
    const input = { kind: 'decision', text: correction, source: 'demo', topic: 'order', checks: { before: [[orders, search]] } };
    const { id: item } = run('inbox', {}, input);
    const review = run('review', { item });
    run('resolve', { item, choice: scope, confirm: review.confirm });
    const sample = (index, wrong) => {
      const required = scope === 'project' || (scope === 'once' && index === 1);
      const checks = { includes: [orders, search] };
      const brief = run('delegate', {}, { task: tr('Write a short summary.', '짧은 보고를 작성해 줘.'), checks,
        ...(scope === 'once' && index === 1 && { once: item }) });
      const received = brief.prompt.includes(correction);
      const lines = [search + ' 6', orders + ' 1'];
      if (received && !wrong) lines.reverse();
      const response = lines.join(' · ');
      const check = run('verify', { task: brief.id }, response);
      if (received !== required || check.ok !== !(wrong && received)) throw Error('Unexpected trial outcome.');
      return { received, response, ok: check.ok, failures: check.failures };
    };
    return { scope, correction, next: sample(1), following: sample(2),
      ...(scope === 'project' && { missed: sample(3, true) }),
      notice: tr('Synthetic responses. No agent was called. Temporary data removed.',
        '예시 응답으로 검사했습니다. 모델 호출 없이 임시 자료를 정리했습니다.') };
  } finally { rmSync(home, { recursive: true, force: true }); }
}
