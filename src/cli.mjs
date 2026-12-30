#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { name, version } from './identity.mjs';
import { paths, plan } from './install.mjs';
import { select } from './projects.mjs';
import { profilePath } from './adapter.mjs';

const [action, ...args] = process.argv.slice(2);
const print = value => console.log(JSON.stringify(value, null, 2));

function check(options) {
  const { summary } = plan(options);
  if (summary.hook !== 'installed' || summary.map !== 'preserve') throw Error('Registration or agent hook missing.');
  const input = { hook_event_name: 'SessionStart', source: 'startup', cwd: options.project };
  const { brain } = paths(options.home);
  const wanted = select(brain, options.agent, input, summary.settings);
  if (!wanted) throw Error('Agent not connected to this project.');
  // Only execute the exact generated command we just compared with the stored definition.
  const run = event => execFileSync('/bin/sh', ['-c', summary.command], {
    input: JSON.stringify(event), encoding: 'utf8', stdio: 'pipe', timeout: 5000,
    env: { PATH: process.env.PATH, HOME: options.home, CODEX_HOME: options.env.CODEX_HOME, CLAUDE_CONFIG_DIR: options.env.CLAUDE_CONFIG_DIR },
  });
  if (!isDeepStrictEqual(JSON.parse(run(input)), wanted) || run({ ...input, cwd: brain })) {
    throw Error('Local hook delivery check failed.');
  }
  return { agent: options.agent, id: summary.id, configured: true, delivery: 'verified locally',
    bytes: Buffer.byteLength(wanted.hookSpecificOutput.additionalContext), unrelatedBytes: 0,
    host: 'unverified: review trust and open a fresh session in the host' };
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
      const options = { project, home, env: {}, agent: 'claude', id };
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
    console.log('Two simulated SessionStart checks passed. No model called. Temporary home removed on exit.');
  } finally { rmSync(home, { recursive: true, force: true }); }
}

function main() {
  if (!action || action === '--help' || action === 'help') {
    console.log(name + ' ' + version + '\n' + [
      'node src/cli.mjs demo',
      'node src/cli.mjs setup --project /absolute/path --id shop --agent claude|codex [--apply [--rule-stdin]]',
      'node src/cli.mjs doctor --project /absolute/path --agent claude|codex',
      'node src/cli.mjs disconnect --project /absolute/path --agent claude|codex [--apply]',
      'setup and disconnect are read-only without --apply. See INSTALL.md.',
    ].join('\n'));
    return;
  }
  if (process.platform === 'win32' || Number(process.versions.node.split('.')[0]) < 20) {
    throw Error('Requires Node 20+ on macOS, Linux or WSL.');
  }
  const schema = { agent: { type: 'string' } };
  if (['setup', 'doctor', 'disconnect'].includes(action)) schema.project = { type: 'string' };
  if (['setup', 'disconnect'].includes(action)) schema.apply = { type: 'boolean' };
  if (action === 'setup') {
    schema.id = { type: 'string' };
    schema['rule-stdin'] = { type: 'boolean' };
  }
  const { values: opts } = parseArgs({ args, options: schema });
  if (action === 'demo' && !args.length) return demo();
  const home = realpathSync(homedir());
  if (action === 'hook') {
    const result = select(paths(home).brain, opts.agent, JSON.parse(readFileSync(0, 'utf8')), profilePath(opts.agent, home, process.env));
    if (result) process.stdout.write(JSON.stringify(result));
    return;
  }
  const options = { ...opts, home, env: process.env };
  if (action === 'doctor') return print(check(options));
  if (!['setup', 'disconnect'].includes(action)) throw Error('Unknown command. Try --help.');
  if (opts['rule-stdin'] && !opts.apply) throw Error('Only supply a rule during setup --apply.');
  const change = plan({ ...options, remove: action === 'disconnect' });
  if (!opts.apply) return print({ ...change.summary, applied: false });
  const text = opts['rule-stdin'] ? readFileSync(0, 'utf8').replace(/\r?\n$/, '') : '';
  if (opts['rule-stdin'] && !text.trim()) throw Error('Expected a nonempty rule on stdin.');
  print(change.apply(text));
}

try {
  main();
} catch (error) {
  if (action !== 'hook') {
    console.error(error instanceof SyntaxError ? 'Invalid JSON. Review local files.' : error.message);
    process.exitCode = 1;
  }
}
