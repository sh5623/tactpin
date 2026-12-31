import test from 'node:test';
import assert from 'node:assert/strict';
import { linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { scanLibrary, transferPlan } from '../src/transfer.mjs';

function fixture(t) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'source-scan-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  function put(key, body) {
    const p = join(root, key);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, body);
    return p;
  }
  const plan = () => transferPlan(scanLibrary(root));
  return {root,put,plan};
}

test('the six legacy categories and their Unicode links survive planning without disclosing bodies', t => {
  const {root,put,plan}=fixture(t);
  for (const dir of ['areas','judgment','lessons','loops','evals','inbox'])
    put(dir+'/weekly.md', 'Private heading\r\n[[areas/weekly]]');
  put('DESIGN.md','[[한국어]]');
  put('한국어.md','[[areas/weekly|보고]]');
  const p=plan();
  assert.equal(p.format,'structured');
  assert.equal(p.counts.files,8);
  assert.deepEqual(Object.values(p.counts.kinds).sort(),[1,1,1,1,1,1,2]);
  assert.equal(p.linkIssues.length,0);
  assert(!JSON.stringify(p).includes('Private heading'));
  assert.equal(plan().digest,p.digest);
  const scan=scanLibrary(root);
  scan.files[0].text+='x';
  assert.throws(()=>transferPlan(scan),/digest/);
});

test('generic and prior-version sources keep generated dashboards separate',t=>{
  const {put,plan}=fixture(t);
  put('personal/Budget.md','Draft');
  assert.equal(plan().format,'generic');
  put('knowledge/areas/shop.md','[[guide]]');
  put('knowledge/lessons/guide.md','Notes');
  put('review/shop.md','Generated');
  put('Start.md','Generated');
  const p=plan();
  assert.equal(p.format,'knowledge');
  assert.equal(p.counts.kinds.work,1);
  assert.equal(p.exclusions.reasons['generated-view'],2);
  assert.equal(p.linkIssues.length,0);
});

test('skips sensitive pages, scripts, invalid data and aliases without reading them into the plan',t=>{
  const {root,put,plan}=fixture(t);
  put('available.md','Reference');
  const marker='gh'+'p_'+'T0'.repeat(16);
  put('private.md',marker);
  const duplicated=put('another.md','Test');
  linkSync(duplicated,join(root,'second.md'));
  symlinkSync(duplicated,join(root,'shortcut.md'));
  put('tools/action.md','Never load these');
  put('script.md','#!/usr/bin/env node\nthrow Error()');
  put('bad.md',Buffer.from([255]));
  const p=plan();
  assert.deepEqual(p.files.map(f=>f.path),['available.md']);
  assert.equal(p.counts.secrets,1);
  assert.equal(p.exclusions.reasons['hard-link'],2);
  assert.equal(p.exclusions.reasons.symlink,1);
  assert(!JSON.stringify(p).includes(marker));
});

test('a bounded scan never presents a partial collection as a complete result',t=>{
  const {root,put}=fixture(t);
  put('one.md','one');
  put('two.md','two');
  for(const budget of [{totalBytes:5},{entries:1},{files:1}])
    assert.throws(()=>scanLibrary(root,'auto',budget),/Maximum/);
});

test('ambiguity, nearer pages, broken links and quoted examples stay distinct',t=>{
  const {put,plan}=fixture(t);
  put('north/order.md','A');
  put('south/order.md','B');
  put('north/data/index.md','[[order]]');
  put('index.md','[[order]]\n[[missing]]\n`[[example]]`');
  const p=plan();
  assert.equal(p.links.total,3);
  assert.equal(p.linkIssues.length,2);
  assert.deepEqual(p.linkIssues.map(i=>i.type).sort(),['ambiguous-link','broken-link']);
});
