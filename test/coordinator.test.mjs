import test from 'node:test';
import assert from 'node:assert/strict';
import { lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { provisionCoordinator } from '../src/coordinator.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'coordinator-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('only create the private coordinator role, preserve user choices on repeat', t => {
  const root = fixture(t);
  const install = () => provisionCoordinator(root, join(root, 'runtime', 'cli.mjs'));
  const { created, directory } = install();
  assert.equal(created, 5);
  const soul = join(directory, 'SOUL.md');
  assert.equal(lstatSync(soul).mode & 0o777, 0o600);
  for (const file of ['AGENTS.md', 'CLAUDE.md', 'SOUL.md', 'skills/delegate/SKILL.md', 'skills/interview/SKILL.md']) {
    assert(readFileSync(join(directory, file), 'utf8').length > 0);
  }
  writeFileSync(soul, 'Keep me');
  assert.equal(install().created, 0);
  assert.equal(readFileSync(soul, 'utf8'), 'Keep me');
});

test('reject symlinked home and existing symlinked role files', t => {
  const root = fixture(t);
  const dir = join(root, 'coordinator');
  const script = join(root, 'cli.mjs');
  symlinkSync(root, dir);
  assert.throws(() => provisionCoordinator(root, script));
  rmSync(dir);
  provisionCoordinator(root, script);
  const role = join(dir, 'AGENTS.md');
  rmSync(role);
  symlinkSync(join(dir, 'SOUL.md'), role);
  assert.throws(() => provisionCoordinator(root, script));
});
