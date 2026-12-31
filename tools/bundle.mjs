// Build a local marketplace from one reviewed tree, never the working directory.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [ref, directory] = process.argv.slice(2);
if (!ref || !directory) throw Error('Usage: node tools/bundle.mjs TREE UNUSED-DIRECTORY');
const cwd = fileURLToPath(new URL('..', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd, maxBuffer: 64 * 1024 * 1024 });
const tree = git('rev-parse', '--verify', '--end-of-options', ref + '^{tree}')
  .toString()
  .trim();
const root = resolve(directory),
  plugin = join(root, 'plugins', 'tactpin');
mkdirSync(root, { mode: 0o700 });
mkdirSync(plugin, { recursive: true, mode: 0o700 });
execFileSync('tar', ['-xf', '-'], {
  cwd: plugin,
  input: git(
    'archive',
    tree,
    '--',
    'src',
    '.codex-plugin',
    '.claude-plugin',
    'skills',
    'LICENSE',
    'INSTALL.md',
    'INSTALL-0.5.md',
    'README.md',
    'README.ko.md',
    'SKILL.md',
    'docs',
    'brand',
  ),
});
function save(folder, data) {
  const d = join(root, folder);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, 'marketplace.json'), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
}
const name = 'tactpin-local',
  source = './plugins/tactpin';
save('.agents/plugins', {
  name,
  interface: { displayName: 'Tactpin' },
  plugins: [
    {
      name: 'tactpin',
      source: { source: 'local', path: source },
      policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
      category: 'Productivity',
    },
  ],
});
save('.claude-plugin', {
  name,
  description: 'Install the Tactpin work folder and agent onboarding skill from a reviewed local package.',
  owner: { name: 'sh5623' },
  plugins: [{ name: 'tactpin', source }],
});
console.log(JSON.stringify({ tree, root, plugin }));
