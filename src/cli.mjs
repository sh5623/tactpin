#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { name, version } from './identity.mjs';
import { trial } from './trial.mjs';
import { watchInterviews } from './schedule.mjs';
import { interview } from './interviews.mjs';
import { noteStatus, refreshProject } from './workspace.mjs';
import { paths, plan, planSpace } from './install.mjs';
import { select, selected, binding, current } from './projects.mjs';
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
  const manual = summary.delivery === 'manual';
  if ((!manual && summary.hook !== 'installed') || summary.map !== 'preserve') throw Error('Registration or agent hook missing.');
  const input = { hook_event_name: 'SessionStart', source: 'startup', cwd: options.project };
  const { brain } = paths(options.home);
  const bound = binding(brain, options.agent, options.project, summary.profile);
  if (manual && (options.session || options.observed)) throw Error('Manual delivery has no startup receipts. Check context explicitly.');
  if (!manual && !summary.routing.safe) {
    process.exitCode = 2;
    return { configured: false, delivery: 'blocked', routing: summary.routing, bot: summary.bot, next: summary.routing.message };
  }
  const context = manual ? current(bound) : selected(brain, options.agent, input, summary.profile);
  if (!context) throw Error('Agent not connected to this project.');
  const { hook: wanted, revision } = context;
  // Only execute the exact generated command we just compared with the stored definition.
  const run = event => execFileSync('/bin/sh', ['-c', summary.command], {
    input: JSON.stringify(event), encoding: 'utf8', stdio: 'pipe', timeout: 5000,
    env: { PATH: process.env.PATH, HOME: options.home, CODEX_HOME: options.env.CODEX_HOME, CLAUDE_CONFIG_DIR: options.env.CLAUDE_CONFIG_DIR },
  });
  if (!manual && (!isDeepStrictEqual(JSON.parse(run(input)), wanted) || run({ ...input, cwd: brain }))) {
    throw Error('Local hook delivery check failed.');
  }
  const host = manual ? { state: 'manual', evidence: 'none' } : deliveryStatus(brain, { id: summary.id, agent: options.agent, profile: summary.profile,
    sessionId: options.session, observed: options.observed, revision });
  if (host.state === 'stale' || (host.state === 'unknown' && (options.session || options.observed))) process.exitCode = 2;
  if (summary.bot && (summary.bot.state !== 'installed' || summary.bot.missing?.length)) process.exitCode = 2;
  return { agent: options.agent, id: summary.id, configured: true, delivery: manual ? 'manual' : 'verified locally',
    note: noteStatus(bound), routing: summary.routing,
    onboardingMode: summary.onboardingMode, bot: summary.bot,
    bytes: Buffer.byteLength(wanted.hookSpecificOutput.additionalContext), budget: 3000, unrelatedBytes: manual ? null : 0,
    settings: summary.settings, profile: summary.profile, revision, host,
    next: summary.bot && summary.bot.state !== 'installed' ? 'Review the bot skill. Existing edits will not be overwritten.'
      : summary.bot?.missing?.length ? 'Review missing or linked workspace files. Preview new-bot again to restore missing files.'
      : manual ? 'Use context and delegate explicitly. No automatic delivery.'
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
      'node src/cli.mjs try [--scope project|once|reject] [--lang ko|en]',
      'node src/cli.mjs init [--folder /absolute/folder] [--id desk] [--lang ko|en] [--rule-stdin] [--apply --confirm TOKEN]',
      'node src/cli.mjs demo',
      'node src/cli.mjs onboard [--interactive] [--lang en|ko] [--folder /absolute/folder] [--project /absolute/path [--agent claude|codex] [--id shop] [--local]]',
      'node src/cli.mjs setup [--delivery auto|manual] [--folder /absolute/folder] [--lang ko|en] --mode existing-bot|new-bot|agent-only [--bot-home /absolute/bot] --project /absolute/path --id shop --agent claude|codex [--local] [--rule-stdin] [--auto-facts|--manual-facts] [--apply --confirm TOKEN]',
      'node src/cli.mjs doctor --project /absolute/path --agent claude|codex [--local] [--observed REVISION] [--session ID]',
      'node src/cli.mjs interview --project /absolute/path --agent claude|codex [--queue-script PATH] [--at HH:MM] [--days 1,2,3,4,5] [--sync|--watch [--interval SECONDS]|--due|--disconnect] [--apply --confirm TOKEN]',
      'Use --space desk or --project and --agent for these commands',
      'context | inbox < proposal.json | queue | review --item ID | status | refresh | review-map [--lines 1-3,8] [--confirm TOKEN]',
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
  const string = { type: 'string' }, flag = { type: 'boolean' };
  if (action === 'try') {
    const { values } = parseArgs({ args, options: { lang: string, scope: string } });
    return print(trial(values));
  }
  if (action === 'init') {
    const { values } = parseArgs({ args, options: { id: string, lang: string, folder: string,
      apply: flag, confirm: string, 'rule-stdin': flag } });
    const rule = values['rule-stdin'] ? stdin().replace(/\r?\n$/, '') : '';
    if (values['rule-stdin'] && !rule.trim()) throw Error('Expected a nonempty rule on stdin.');
    const init = planSpace({ ...values, home: realpathSync(homedir()), env: process.env }, rule);
    return print(values.apply ? init.apply(values.confirm) : init.preview);
  }
  if (action === 'onboard') {
    const str = { type: 'string' };
    const { values } = parseArgs({ args, options: {
      lang: str, project: str, agent: str, id: str, folder: str, delivery: str, interactive: flag, local: flag,
    } });
    if (values.project || values.interactive) {
      return interactive({ ...values, home: realpathSync(homedir()), env: process.env });
    }
    return print({ start: values.lang === 'ko'
      ? ['예시로 교정 체험하기', '개인 업무 폴더 만들기', '내 프로젝트에 적용하기']
      : ['Try a correction', 'Create a personal work folder', 'Connect my project'],
      ...onboarding(values.lang) });
  }
  const schema = { agent: string };
  if (actions.includes(action)) schema.space = string;
  if (action === 'review-map') schema.lines = string;
  if (action === 'interview') Object.assign(schema, { project: string, 'queue-script': string, at: string,
    days: string, preview: flag, apply: flag, confirm: string, disconnect: flag, due: flag, sync: flag,
    watch: flag, interval: string });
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
    schema.mode = string;
    schema.folder = string;
    schema.lang = string;
    schema.delivery = string;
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
    const caller = process.env.TACTPIN_CALLER_CONFIG;
    const result = selected(brain, opts.agent, input, profile, caller ? join(caller, 'settings.json') : undefined);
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
  if (opts.space && opts.project) throw Error('Select either --space or --project.');
  if (!opts.space && (!opts.agent || !opts.project)) throw Error('Supply --space or --agent and --project. See --help.');
  if (action === 'interview') {
    const brain = paths(home).brain;
    if (options.watch) return watchInterviews(options, brain);
    if (options.interval !== undefined) throw Error('Use --interval with --watch.');
    const result = interview({ ...options, queueScript: opts['queue-script'] }, brain);
    if (opts.sync) {
      const { id } = binding(brain, opts.agent, opts.project, profilePath(opts.agent, home, process.env));
      const warnings = refreshProject(brain, id);
      if (warnings.length) result.warnings = [...(result.warnings ?? []), ...warnings];
    }
    return print(result);
  }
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
