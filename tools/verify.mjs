// Run tests and the demo on one git tree, even during concurrent development.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url));
const ref = process.argv[2] ?? 'HEAD';
const git = (...args) => execFileSync('git', args, { cwd: repo, maxBuffer: 64 * 1024 * 1024 });
const tree = git('rev-parse','--verify','--end-of-options',ref + '^{tree}').toString().trim();
console.log('Checking Git tree ' + tree + ' on ' + process.version);
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'tactpin-check-')));
try {
  const home = join(temp, 'home'), cwd = join(temp, 'snapshot'), scratch = join(temp, 'tmp');
  for (const dir of [home,cwd,scratch]) mkdirSync(dir, { mode: 0o700 });
  const env = { HOME: home, PATH: process.env.PATH, TMPDIR: scratch, GIT_CONFIG_NOSYSTEM:'1', GIT_CONFIG_GLOBAL:'/dev/null' };
  execFileSync('tar', ['-xf','-'], { input: git('archive',tree), cwd, env });
  const tests = readdirSync(join(cwd,'test')).filter(f => f.endsWith('.test.mjs')).sort();
  if (!tests.length) throw Error('The tree has no test files.');
  const run = (...args) => execFileSync(process.execPath, args, { cwd, env, stdio: 'inherit' });
  run('--test',...tests.map(file => join('test',file)));
  run('src/cli.mjs','demo');
  if (readdirSync(join(cwd, 'src')).includes('tactpin.mjs')) run('src/tactpin.mjs','try');
  if (readdirSync(home).length) throw Error('Unexpected files left in the isolated outer home.');
} finally { rmSync(temp, { force: true, recursive: true }); }
