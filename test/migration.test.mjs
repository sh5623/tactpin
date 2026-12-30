import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync, mkdtempSync, realpathSync, rmSync, renameSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { version } from '../src/identity.mjs';

const src = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const read = file => readFileSync(file, 'utf8');
function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'tp-move-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, "my 'home'");
  const bot = join(root, 'existing bot');
  const old = join(root, 'old notes');
  const out = join(home, 'Tactpin');
  const knowledge = join(out, 'knowledge');
  const env = { HOME: home, PATH: process.env.PATH, TMPDIR: root, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const put = (file, content) => {
    mkdirSync(join(file,'..'), { recursive: true, mode: 0o700 });
    writeFileSync(file,content, { mode: 0o600 });
  };
  mkdirSync(home, { mode: 0o700 });
  execFileSync('git', ['init','-q','--template=',old], { env, cwd: root });
  put(join(old,'README.md'),'# Example\n[[rules]]\n');
  put(join(old,'areas/common.md'),'---\nupdated: test\n---\nAsk for decisions.\nShared notes live in {{BRAIN}}.\n');
  put(join(old,'areas/shop.md'),'---\nkind: area\n---\nOrder failures first.\n' + 'private long text '.repeat(350));
  put(join(old,'areas/support.md'),'Ticket backlog first.\n');
  for (const section of ['loops','judgment','lessons','inbox','evals']) put(join(old,section,'rules.md'),section + ' original');
  put(join(old,'tools/config.local.json'),'private');
  put(join(old,'tools/lint.mjs'),'throw Error("must not run");');
  put(join(old,'tools/setup.mjs'),'throw Error("never import");');
  put(join(old,'.obsidian/preferences.json'),'private');
  put(join(bot,'SOUL.md'),'Read ' + old + '/README.md and use ' + old + '/tools/lint.mjs.');
  put(join(bot,'skills/current/SKILL.md'),'Read ' + old + '/loops/rules.md');
  put(join(bot,'MEMORY.md'),'unchanged');
  const runtime = join(home,'.local/share/tactpin/releases',version,'cli.mjs');
  function run(args, code = 0, data = '') {
    const p = spawnSync(process.execPath,[args[0] === 'init' ? src : runtime,...args],
      { cwd: root, input: typeof data === 'string' ? data : JSON.stringify(data), env, encoding:'utf8', timeout:20000 });
    assert.equal(p.status,code,p.stderr || p.stdout);
    return code === 1 ? p.stderr : JSON.parse(p.stdout);
  }
  function apply(args) {
    const { confirm } = run(args);
    assert(confirm);
    return run([...args,'--apply','--confirm',confirm]);
  }
  const init = id => apply(['init','--id',id,'--lang','ko']);
  init('desk');
  const move = ['migrate','--from',old,'--area','shop','--space','desk'];
  const review = ['review-map','--space','desk','--lines','1','--common-lines','1-2'];
  const approve = (args = review) => run([...args,'--confirm',run(args).confirm]);
  const context = () => run(['context','--space','desk']);
  return { home,bot,old,root,out,knowledge,env,run,apply,init,move,review,approve,context,put };
}

test('migration binds all copied pages and never deletes source, reads hidden config or silently approves a map', t => {
  const f = fixture(t);
  const plan = f.run(f.move);
  assert.equal(plan.applied,false);
  assert(!existsSync(f.knowledge));
  assert(!JSON.stringify(plan).includes('private long text'));
  f.put(join(f.old,'judgment/rules.md'),'edited');
  assert.match(f.run([...f.move,'--apply','--confirm',plan.confirm],1), /preview/i);
  assert(!existsSync(f.knowledge));
  const oldContext = f.context();
  const res = f.apply(f.move);
  assert.equal(res.pages,9);
  assert(res.verified);
  for (const file of plan.files) assert.equal(read(join(f.knowledge,file.key)),read(join(f.old,file.key)));
  for (const name of ['.git','.obsidian','tools']) assert(!existsSync(join(f.knowledge,name)));
  assert.equal(f.context().text,oldContext.text);
  assert.equal(f.context().note.state,'pending');
  assert(read(join(f.out,'Start.md')).includes('knowledge/README.md'));
  assert.match(f.run(['review-map','--space','desk'],1),/3000/);
  const previous = f.run(f.review);
  assert(previous.sourceBytes>3000 && previous.bytes<3000);
  assert(previous.text.includes(f.knowledge) && !previous.text.includes('private long text'));
  f.put(join(f.knowledge,'areas/common.md'),'Changed shared text.\nSee {{BRAIN}}.\n');
  assert.match(f.run([...f.review,'--confirm',previous.confirm],1),/changed/);
  f.approve();
  renameSync(f.old, f.old + '-offline');
  const data = f.context();
  assert(data.text.includes('Changed shared text.') && data.text.includes('Order failures first.'));
  assert(!data.text.includes('private long text'));
  assert.equal(data.note.state,'reviewed');
  f.init('support');
  f.apply(['migrate','--space','support','--area','support']);
  f.approve(['review-map','--space','support']);
  const other = f.run(['context','--space','support']);
  assert(other.text.includes('Changed shared text.') && other.text.includes('Ticket backlog first.'));
  assert(!other.text.includes('Order failures first.'));
  assert(!f.context().text.includes('Ticket backlog first.'));
  f.put(join(f.knowledge,'areas/common.md'),'Revised again.');
  assert.equal(f.context().note.state,'pending');
  assert.equal(f.context().revision,data.revision);
});

test('reject linked input, unapproved tools, repeated copies and ambiguous marker variables', t => {
  const f = fixture(t);
  const link = join(f.old,'areas/linked.md');
  symlinkSync(join(f.old,'README.md'),link);
  assert.match(f.run(f.move,1),/linked/i);
  rmSync(link);
  f.put(join(f.old,'areas/shop.md'),'See {{BOT_HOME}} for instructions.');
  const preview = f.run(f.move);
  assert.match(f.run([...f.move,'--include-tools','--apply','--confirm',preview.confirm],1),/preview/i);
  f.apply([...f.move,'--include-tools']);
  assert(existsSync(join(f.knowledge,'tools/lint.mjs')));
  assert(!existsSync(join(f.knowledge,'tools/config.local.json')));
  assert(!existsSync(join(f.knowledge,'tools/setup.mjs')));
  assert.match(f.run(f.move,1),/already/);
  assert.match(f.run(f.review,1),/marker/);
  f.approve([...f.review,'--bot-home',f.bot]);
  assert(f.context().text.includes(f.bot));
});

test('a separately approved standalone skill and role changes survive source removal and can be undone', t => {
  const f = fixture(t);
  f.apply([...f.move,'--include-tools']);
  const args=['transition','--space','desk','--bot-home',f.bot,'--from',f.old,'--retarget'];
  assert.match(f.run(args,1),/Review/);
  f.approve();
  const soul=join(f.bot,'SOUL.md'), other=join(f.bot,'skills/current/SKILL.md');
  const original=[read(soul),read(other)];
  const p=f.run(args);
  assert.equal(p.files.length,3);
  assert.deepEqual(p.warnings,[]);
  assert.deepEqual([read(soul),read(other)],original);
  f.apply(args);
  assert(read(soul).includes(f.knowledge) && read(other).includes(f.knowledge));
  assert.equal(read(join(f.bot,'MEMORY.md')),'unchanged');
  const skill=join(f.bot,'skills/tactpin-space-desk/SKILL.md');
  const line=read(skill).split('\n').find(line=>line.includes(' context --space '));
  const execute=()=>spawnSync('/bin/sh',['-c',line],{cwd:f.bot,env:f.env,encoding:'utf8'});
  renameSync(f.old,f.old+'-offline');
  assert.deepEqual(JSON.parse(execute().stdout),f.context());
  const restore=['transition','--space','desk','--bot-home',f.bot,'--restore'];
  const changed=read(soul);
  f.put(soul,'user edit');
  assert.match(f.run(restore,1),/edited/);
  assert.equal(read(soul),'user edit');
  f.put(soul,changed);
  f.apply(restore);
  assert(!existsSync(skill));
  assert.deepEqual([read(soul),read(other)],original);
  assert.notEqual(execute().status,0);
});

test('a report correction stays out of unrelated handoffs, startup, and other workflow checks', t => {
  const f=fixture(t);
  const call=(op,args=[],data='',code=0)=>f.run([op,'--space','desk',...args],code,data);
  const item=call('inbox',[],{kind:'decision',workflow:'weekly',topic:'order',text:'Payments before volume.',source:'user',
    checks:{before:[['Payments','Volume']]}}).id;
  const r=call('review',['--item',item]);
  assert.equal(r.workflow,'weekly');
  call('resolve',['--item',item,'--choice','project','--confirm',r.confirm]);
  assert(!f.context().text.includes('Payments'));
  const weekly=call('delegate',[],{task:'Write weekly report',workflow:'weekly'});
  assert(weekly.prompt.includes('Payments before volume.'));
  assert(!call('verify',['--task',weekly.id],'Volume then Payments',2).ok);
  const other=call('delegate',[],{task:'Draft leave request',workflow:'leave',checks:{includes:['Friday']}});
  assert(!other.prompt.includes('Payments'));
  assert(call('verify',['--task',other.id],'Friday').ok);
  assert.deepEqual(call('status').workflows,['weekly']);
});

test('teach previews privately, binds its scope and checks, and never applies a wrong topic or consent', t => {
  const f = fixture(t);
  const args = ['teach','--space','desk'];
  const input = { workflow: 'handoff', topic: 'title', text: 'Keep the opening concise.', checks: { startsWith: 'Status' } };
  const p = f.run(args,0,input);
  assert(!p.applied && p.checks.startsWith === 'Status');
  assert.equal(f.run(['queue','--space','desk']).length,0);
  const apply = [...args,'--apply','--confirm',p.confirm];
  f.run(apply,1,{...input, workflow:'other'});
  f.run(apply,1,{...input, checks:{startsWith:'Changed'}});
  f.run([...apply,'--choice','once'],1,input);
  const r = f.run(apply,0,input);
  assert.equal(r.status,'applied');
  const handoff = f.run(['delegate','--space','desk'],0,{task:'Write the report.',workflow:'handoff'});
  assert(!handoff.prompt.includes('Status'));
  assert.deepEqual(f.run(['verify','--space','desk','--task',handoff.id],2,'Late').failures,['startsWith']);
  assert.equal(f.run(['status','--space','desk']).additionalApproved,1);
  assert(!f.context().text.includes(input.text));
});

test('one-time named checks apply only to the chosen workflow and are consumed once', t => {
  const f=fixture(t);
  const args=['teach','--space','desk','--choice','once'];
  const proposal={ workflow:'notes', topic:'style', text:'Start with a date.', checks:{startsWith:'2026'} };
  const rec=f.run([...args,'--apply','--confirm',f.run(args,0,proposal).confirm],0,proposal);
  const consume={task:'Write notes.',once:rec.id,workflow:'notes'};
  assert.equal(rec.status,'once');
  f.run(['delegate','--space','desk'],1,{ ...consume, workflow:'wrong' });
  assert(f.run(['delegate','--space','desk'],0,consume).prompt.includes('Start with a date.'));
  f.run(['delegate','--space','desk'],1,consume);
});

test('a standalone assistant uses its own queue, never starts Git, and restore revokes both commands', t => {
  const f=fixture(t);
  const q=join(f.bot,'scripts/interview/queue.mjs');
  f.put(q,'console.log("[]");');
  const link=['transition','--space','desk','--bot-home',f.bot];
  f.apply(link);
  const connect=['interview','--space','desk','--queue-script',q];
  const { commands }=f.apply(connect);
  const call=()=>spawnSync('/bin/sh',['-c',commands.sync],{env:f.env,cwd:f.bot,encoding:'utf8'});
  assert.equal(JSON.parse(call().stdout).added,0);
  f.apply([...link,'--restore']);
  assert(!f.run(['interview','--space','desk']).configured);
  assert.notEqual(call().status,0);
});

test('a Korean first run shows the same work name and localized scope in the note, review and CLI', t => {
  const f = fixture(t);
  const rec = f.apply(['init','--id','weekly','--title','주간 보고','--lang','ko']);
  for (const path of [rec.notes.area, rec.notes.review, rec.notes.start]) assert.match(read(path), /주간 보고/);
  assert.equal(f.run(['status','--space','weekly']).basePreference, 'empty');
  assert.equal(f.run(['context','--space','weekly']).title,'주간 보고');
  const draft = f.run(['teach','--space','weekly'],0,{
    workflow:'orders', topic:'순서', text:'주문 실패를 먼저 쓴다.', checks:{ startsWith: '주문' },
  });
  assert.match(draft.scope,/유형/);
  assert.match(draft.checkScope,/검사/);
});
