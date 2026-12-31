#!/usr/bin/env node
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync, realpathSync, mkdtempSync, rmSync } from 'node:fs';
import { command, hook, mcpCall } from './engine.mjs';
import { serve, retryInfo } from './stdio.mjs';
import { release } from './vault.mjs';

const [action, id, generation, ...rest] = process.argv.slice(2);
const home = homedir();
const print = (data) => console.log(JSON.stringify(data, null, 2));

function input() {
  if (process.stdin.isTTY) return {};
  const data = readFileSync(0, 'utf8');
  if (Buffer.byteLength(data) > 2097152) throw Error('JSON request exceeds 2 MiB.');
  if (!data.trim()) return {};
  try {
    return JSON.parse(data);
  } catch {
    throw Error('Supply a single valid JSON object on stdin.');
  }
}

function trial() {
  const temp = mkdtempSync(join(realpathSync(tmpdir()), 'tactpin-try-'));
  const work = 'weekly',
    run = (method, row) => command(temp, method, { work, ...row });
  const apply = (method, row) => run(method, { ...row, confirm: run(method, row).confirm });
  try {
    const { connection } = apply('start', { title: 'Weekly report', host: 'claude', id: 'author' });
    const { connection: c } = apply('connect', { works: [work], host: 'codex', id: 'reviewer' });
    const author = { by: connection.id, generation: connection.generation };
    const reviewer = { by: c.id, generation: c.generation };
    const q = run('propose', {
      ...author,
      topic: 'Order',
      text: 'List failed orders before slow searches.',
      checks: { before: [['Failed orders', 'Slow searches']] },
    });
    run('propose', { ...reviewer, topic: 'Order', text: 'Sort incidents by frequency.' });
    const questions = run('questions', {}).questions.length;
    apply('resolve', { question: q.question, proposal: q.proposal, choice: 'always' });
    const checks = ['Slow searches 7. Failed orders 2.', 'Failed orders 2. Slow searches 7.'].map((output) => {
      const task = run('delegate', { ...reviewer, to: 'author', task: 'Prepare a weekly report.' });
      return { output, status: run('verify', { ...reviewer, task: task.task, output }).status };
    });
    return { example: true, modelCalls: 0, questions, approved: run('context', reviewer).text, checks };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

try {
  if (action === 'try') print(trial());
  else if (!action || ['help', '--help', '--version'].includes(action)) {
    print({
      version: release,
      usage: 'node tactpin.mjs ACTION < request.json',
      start:
        'Send {"work":"weekly","title":"Weekly report","host":"claude"} and review the preview. Repeat with its confirm field after approval.',
      commands:
        'try start restore upgrade work connect disconnect status probe session refresh documents make-editable promote mark revise share extend lint usage cases eval score context ack live guide correct propose note questions route sync claim delivered release resolve retire delegate verify feedback health capture weekly triage import update audit coverage organize assign publish sources adopt trust observe legacy history reuse',
      server: 'node tactpin.mjs mcp ID GENERATION',
    });
  } else if (action === 'mcp' || action === 'hook') {
    if (!id || !generation || rest.length) throw Error('Require the selected connection ID and generation.');
    if (action === 'hook') print(hook(home, id, generation, input()));
    else await serve((method, args) => mcpCall(home, id, generation, method, args), release);
  } else {
    if (id !== undefined) throw Error('Supply arguments as a JSON object on stdin.');
    const result=command(home, action, input());
    print(result);
    if(action==='session'&&!result.ok)process.exitCode=1;
  }
} catch (e) {
  if (action === 'hook') print({});
  else {
    console.error(['TACTPIN_BUSY','CAPTURE_ID_CONFLICT'].includes(e.code) ? JSON.stringify(retryInfo(e)) : e.message);
    process.exitCode = 1;
  }
}
