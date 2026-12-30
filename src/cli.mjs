#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { name, version } from './identity.mjs';
import { paths, plan } from './install.mjs';
import { select, selected } from './projects.mjs';
import { deliveryStatus, recordDelivery } from './delivery.mjs';
import { actions, workflow } from './workflow.mjs';
import { isatty } from 'node:tty';
import { profilePath } from './adapter.mjs';
import { onboarding } from './onboarding.mjs';
import { interactive } from './wizard.mjs';

const [action, ...args] = process.argv.slice(2);
const print = value => console.log(JSON.stringify(value, null, 2));

function check(options) {
  const { summary } = plan({ ...options, inspectOnly: true });
  if (summary.hook !== 'installed' || summary.map !== 'preserve') throw Error('Registration or agent hook missing.');
  const input = { hook_event_name: 'SessionStart', source: 'startup', cwd: options.project };
  const { brain } = paths(options.home);
  const context = selected(brain, options.agent, input, summary.profile);
  if (!context) throw Error('Agent not connected to this project.');
  const { hook: wanted, revision } = context;
  // Only execute the exact generated command we just compared with the stored definition.
  const run = event => execFileSync('/bin/sh', ['-c', summary.command], {
    input: JSON.stringify(event), encoding: 'utf8', stdio: 'pipe', timeout: 5000,
    env: { PATH: process.env.PATH, HOME: options.home, CODEX_HOME: options.env.CODEX_HOME, CLAUDE_CONFIG_DIR: options.env.CLAUDE_CONFIG_DIR },
  });
  if (!isDeepStrictEqual(JSON.parse(run(input)), wanted) || run({ ...input, cwd: brain })) {
    throw Error('Local hook delivery check failed.');
  }
  const host = deliveryStatus(brain, { id: summary.id, agent: options.agent, profile: summary.profile,
    sessionId: options.session, observed: options.observed, revision });
  if (host.state === 'stale' || (host.state === 'unknown' && (options.session || options.observed))) process.exitCode = 2;
  if (summary.bot && (summary.bot.state !== 'installed' || summary.bot.missing?.length)) process.exitCode = 2;
  return { agent: options.agent, id: summary.id, configured: true, delivery: 'verified locally',
    onboardingMode: summary.onboardingMode, bot: summary.bot,
    bytes: Buffer.byteLength(wanted.hookSpecificOutput.additionalContext), unrelatedBytes: 0,
    settings: summary.settings, profile: summary.profile, revision, host,
    next: summary.bot && summary.bot.state !== 'installed' ? 'Review the bot skill. Existing edits will not be overwritten.'
      : summary.bot?.missing?.length ? 'Review missing or linked workspace files. Preview new-bot again to restore missing files.'
      : host.state === 'current' ? 'Observed revision matches.' : 'Open a fresh session and compare the reported revision with doctor --observed.' };
}

function demo() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), name + '-')));
  try {
    const setup = (id, rule) => {
      const project = join(home, 'repos', id, 'app');
      mkdirSync(project, { recursive: true });
      execFileSync('git', ['init', '-q', '--template=', project], { env: {
        HOME: home, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
      } });
      const options = { project, home, env: {}, agent: 'claude', id, mode: 'new-bot' };
      if (rule) {
        plan(options).apply(rule);
        check(options);
      }
      const map = select(paths(home).brain, 'claude', { hook_event_name: 'SessionStart', cwd: project }, profilePath('claude', home));
      return map?.hookSpecificOutput.additionalContext.split('\n').at(-1) ?? '(no context)';
    };
    console.log(name + ' • same folder name, three local Git repositories');
    console.log('shop/app   ', setup('shop', 'Lead with accessibility issues in the weekly handoff.'));
    console.log('desk/app   ', setup('desk', 'Lead with refund delays in the weekly handoff.'));
    console.log('other/app  ', setup('other'));
    const opts = { home, env: {}, agent: 'claude', project: join(home, 'repos/shop/app') };
    const simulate = (action, values, input) => workflow(action, { ...opts, ...values }, paths(home).brain, input);
    const start = simulate('context');
    const proposal = simulate('inbox', {}, { kind: 'decision', topic: 'closing', text: 'Close with Owner: Jay', source: 'Demo owner' });
    const item = proposal.id;
    const review = simulate('review', { item });
    // Simulated approval and synthetic responses, confined to this disposable home.
    const change = simulate('resolve', { item, choice: 'project', confirm: review.confirm });
    const task = { task: 'Draft a weekly handoff.', checks: { endsWith: 'Owner: Jay' } };
    const first = simulate('delegate', {}, task);
    const failed = simulate('verify', { task: first.id }, 'Issues listed.');
    const again = simulate('delegate', {}, task);
    const passed = simulate('verify', { task: again.id }, 'Issues listed.\nOwner: Jay');
    if (start.revision === change.revision || failed.ok || !passed.ok) throw Error('Unexpected demo result.');
    console.log('Owner approved a new closing line. Previous session is now stale.');
    console.log('First response missed the closing line. Gap recorded. Fresh response passed.');
    console.log('Simulated hook checks and synthetic responses only. No model called. Temporary home removed on exit.');
  } finally { rmSync(home, { recursive: true, force: true }); }
}

function stdin() {
  if (isatty(0)) throw Error('Expected input on stdin.');
  const text = readFileSync(0, 'utf8');
  if (Buffer.byteLength(text) > 1024 * 1024) throw Error('Input exceeds 1 MiB.');
  return text;
}

async function main() {
  if (!action || action === '--help' || action === 'help') {
    console.log(name + ' ' + version + '\n' + [
      'node src/cli.mjs demo',
      'node src/cli.mjs onboard [--lang en|ko] [--project /absolute/path [--agent claude|codex] [--id shop] [--local]]',
      'node src/cli.mjs setup --mode existing-bot|new-bot|agent-only [--bot-home /absolute/bot] --project /absolute/path --id shop --agent claude|codex [--local] [--rule-stdin] [--auto-facts|--manual-facts] [--apply --confirm TOKEN]',
      'node src/cli.mjs doctor --project /absolute/path --agent claude|codex [--local] [--observed REVISION] [--session ID]',
      'Use --project and --agent on every workflow command:',
      'context | inbox < proposal.json | queue | review --item ID | status | review-map [--confirm TOKEN]',
      'resolve --item ID --choice once|reject|project|retire [--confirm TOKEN]',
      'delegate [--observed REVISION] [--session ID] < task.json | verify --task ID < answer.txt',
      'node src/cli.mjs disconnect --project /absolute/path --agent claude|codex [--apply]',
      'setup and disconnect are read-only without --apply. See INSTALL.md.',
    ].join('\n'));
    return;
  }
  if (process.platform === 'win32' || Number(process.versions.node.split('.')[0]) < 20) {
    throw Error('Requires Node 20+ on macOS, Linux or WSL.');
  }
  if (action === 'onboard') {
    const str = { type: 'string' };
    const { values } = parseArgs({ args, options: {
      lang: str, project: str, agent: str, id: str, local: { type: 'boolean' },
    } });
    if (values.project) {
      return interactive({ ...values, home: realpathSync(homedir()), env: process.env });
    }
    return print(onboarding(values.lang));
  }
  const schema = { agent: { type: 'string' } };
  if (['setup', 'doctor', 'disconnect', ...actions].includes(action)) schema.project = { type: 'string' };
  if (['setup', 'doctor', 'disconnect'].includes(action)) schema.local = { type: 'boolean' };
  if (['doctor', 'delegate', 'context'].includes(action)) {
    schema.observed = { type: 'string' };
    schema.session = { type: 'string' };
  }
  if (['review-map', 'resolve', 'setup'].includes(action)) schema.confirm = { type: 'string' };
  if (['review', 'resolve'].includes(action)) schema.item = { type: 'string' };
  if (action === 'resolve') schema.choice = { type: 'string' };
  if (action === 'verify') schema.task = { type: 'string' };
  if (['setup', 'disconnect'].includes(action)) schema.apply = { type: 'boolean' };
  if (action === 'setup') {
    schema.mode = { type: 'string' };
    schema['bot-home'] = { type: 'string' };
    schema.id = { type: 'string' };
    schema['rule-stdin'] = { type: 'boolean' };
    schema['auto-facts'] = { type: 'boolean' };
    schema['manual-facts'] = { type: 'boolean' };
  }
  const { values: opts } = parseArgs({ args, options: schema });
  if (action === 'demo' && !args.length) return demo();
  const home = realpathSync(homedir());
  if (action === 'hook') {
    const input = JSON.parse(stdin());
    const { brain } = paths(home);
    const profile = profilePath(opts.agent, home, process.env);
    const result = selected(brain, opts.agent, input, profile);
    if (result) {
      if (input.hook_event_name === 'SessionStart') recordDelivery(brain, { id: result.id, agent: opts.agent,
        revision: result.revision, profile, sessionId: input.session_id, event: input.source || 'SessionStart' });
      process.stdout.write(JSON.stringify(result.hook));
    }
    return;
  }
  const options = { ...opts, home, env: process.env, botHome: opts['bot-home'] };
  if (action === 'setup' && opts.mode === undefined && !opts.apply && opts['bot-home'] === undefined && !opts['rule-stdin']) {
    return print({ ...onboarding(), applied: false });
  }
  if (!opts.agent || !opts.project) throw Error('Supply --agent and --project. See --help.');
  if (actions.includes(action)) {
    const input = ['delegate', 'inbox'].includes(action) ? JSON.parse(stdin()) : action === 'verify' ? stdin() : undefined;
    const result = workflow(action, options, paths(home).brain, input);
    print(result);
    if (action === 'verify' && !result.ok) process.exitCode = 2;
    return;
  }
  if (action === 'doctor') return print(check(options));
  if (!['setup', 'disconnect'].includes(action)) throw Error('Unknown command. Try --help.');
  if (opts['auto-facts'] && opts['manual-facts']) throw Error('Choose one fact policy.');
  if (opts['auto-facts'] || opts['manual-facts']) options.autoFacts = !!opts['auto-facts'];
  const change = plan({ ...options, remove: action === 'disconnect' });
  const text = opts['rule-stdin'] ? stdin().replace(/\r?\n$/, '') : '';
  if (opts['rule-stdin'] && !text.trim()) throw Error('Expected a nonempty rule on stdin.');
  const preview = change.preview(text);
  if (!opts.apply) return print(preview);
  if (action === 'setup' && opts.confirm !== preview.confirm) throw Error('Show setup preview and pass --apply --confirm TOKEN for those exact changes.');
  print(change.apply(text));
}

try {
  await main();
} catch (error) {
  if (action !== 'hook') {
    console.error(error instanceof SyntaxError ? 'Invalid JSON. Review local files.' : error.message);
    process.exitCode = 1;
  }
}
