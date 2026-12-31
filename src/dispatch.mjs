// The same host command may be copied between profiles. A command alone grants nothing.
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { readFileSync } from 'node:fs';
import { profilePath } from './adapter.mjs';
import { current, disk } from './vault.mjs';
import { hook } from './engine.mjs';

function deliver() {
  const [action, flag, host, ...rest] = process.argv.slice(2);
  if (action !== 'hook' || flag !== '--agent' || !['claude', 'codex'].includes(host) || rest.length) return {};
  const home = homedir();
  const profile = dirname(profilePath(host, home, process.env));
  const data = current(disk(home));
  const matches = data?.state.connections.filter(
    (c) => c.sharedLauncher === true && c.delivery === 'hook' && c.host === host && c.path === profile,
  );
  if (matches?.length !== 1 || process.stdin.isTTY) return {};
  const raw = readFileSync(0, 'utf8');
  if (Buffer.byteLength(raw) > 2097152) return {};
  return hook(home, matches[0].id, matches[0].generation, JSON.parse(raw));
}
try {
  console.log(JSON.stringify(deliver()));
} catch {
  console.log('{}');
}
