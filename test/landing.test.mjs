import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (name) => readFileSync(join(root, 'site', name), 'utf8');

test('the landing page identifies seven tools without terminal-specific labels in the orbit', () => {
  const html = read('index.html');
  assert.match(html, /<html lang="en"/);
  assert.match(html, /id="ko"/);
  const hero = html.slice(html.indexOf('id="hero"'), html.indexOf('id="example"'));
  assert.match(hero, /Claude, Codex, Gemini, Grok, Agent, MCP, Orca/);
  assert.doesNotMatch(hero, /CLI|VS Code|Team bot/);
  const orbit = read('orbit.js');
  const symbols = Array.from(orbit.matchAll(/case '(\w+)':/g), m => m[1]);
  assert.deepEqual(symbols, ['Claude', 'Codex', 'Gemini', 'Grok', 'Agent', 'MCP', 'Orca']);
  const footer = html.match(/<footer\b[^>]*>([\s\S]+?)<\/footer>/)[1];
  assert.doesNotMatch(footer, /<a\b|<button\b/);
  assert.equal(footer.replace(/<[^>]+>/g, '').trim(), '');
  assert.equal((footer.match(/<svg\b/g) || []).length, 3);
});

test('the standalone site embeds the same scripts, styles and notices and refuses overwrites', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'tactpin-site-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const to = join(folder, 'index.html');
  const write = () => execFileSync(process.execPath, [join(root, 'tools/standalone-site.mjs'), to], {
    cwd: folder, stdio: 'pipe',
  });
  write();
  const html = readFileSync(to, 'utf8');
  for (const file of ['app.js', 'orbit.js', 'style.css']) assert(html.includes(read(file)));
  assert(!/<script\s+src=|rel="stylesheet"/.test(html));
  assert.equal((html.match(/MIT License/g) || []).length, 2);
  assert.throws(write);
  assert.equal(readFileSync(to, 'utf8'), html);
});
