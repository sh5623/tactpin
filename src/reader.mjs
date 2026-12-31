// Read-only fallback for terminals without an MCP server. The tag detects
// cross-profile, cross-work and stale invocations. It never grants access.
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { current, digest, disk, read, release } from './vault.mjs';
import { profilePath } from './adapter.mjs';
import { hookWork, hookSelection } from './connectors.mjs';
import { readerLookup } from './engine.mjs';
import { recordUsage } from './operations.mjs';

const tagFor = (c, ctx) => digest([c.host, c.path, c.id, c.generation, ctx.work, ctx.revision]).slice(0, 24);

export function readHint(c, ctx) {
  if (c.delivery !== 'hook' || !['claude', 'codex'].includes(c.host)) return '';
  return 'node "$HOME/.local/share/tactpin/releases/' + release + '/reader.mjs" ' + c.host + ' ' + tagFor(c, ctx);
}

const reasons = new Set([
  'hook-conflict',
  'hooks-disabled',
  'hook-missing',
  'other-tactpin-hook',
  'profile-unreadable-or-modified',
  'settings-unreadable',
  'context-unavailable',
]);
export function failureBrief(event, reason, lang) {
  const code = reasons.has(reason) ? reason : 'connection-unavailable';
  const text =
    lang === 'ko'
      ? '중지. 이 세션에 Tactpin 업무 지침이 전달되지 않았습니다. 담당자가 현재 폴더에서 probe로 연결을 확인한 뒤 새 세션을 여세요.'
      : 'Stop. Tactpin guidance was not delivered. Ask the owner to run probe for this checkout, repair the connection and start a new session.';
  return {
    hookSpecificOutput: { hookEventName: event.hook_event_name, additionalContext: text + ' [' + code + ']' },
  };
}

// The device registration can still identify a checkout while the private
// ledger is unavailable. It must never be used as a source of knowledge.
export function offlineWarning(d, id, generation, event, host) {
  try {
    const { connections } = JSON.parse(read(d.registry, 8 * 1024 * 1024));
    const candidates = connections.filter(
      (c) =>
        c.delivery === 'hook' &&
        (host
          ? c.sharedLauncher === true &&
            c.host === host &&
            dirname(profilePath(host, d.home, process.env)) === c.path
          : c.id === id && c.generation === generation),
    );
    if (candidates.length === 1 && hookSelection({ ...d, input: candidates[0], event }))
      return failureBrief(event, 'context-unavailable', 'en');
  } catch {
    /* An untrusted or missing registration cannot identify this session. */
  }
  return {};
}

function open([host, tag, key, ...rest]) {
  if (!['claude', 'codex'].includes(host) || !/^[a-f0-9]{24}$/.test(tag) || rest.length) throw Error();
  const home = homedir(),
    d = disk(home);
  const profile = dirname(profilePath(host, home, process.env));
  const candidates = current(d)?.state.connections.filter(
    (c) => c.host === host && c.path === profile && c.delivery === 'hook',
  );
  if (candidates?.length !== 1) throw Error();
  const c = candidates[0];
  const work = hookWork({ ...d, input: c, event: { cwd: process.cwd(), hook_event_name: 'SessionStart' } });
  if (!work) throw Error();
  const auth = { work, by: c.id, generation: c.generation };
  const context = () => readerLookup(home, 'context', auth);
  const ctx = context();
  if (tag !== tagFor(c, ctx)) throw Error();
  if (key === undefined) {
    recordUsage(d, 'context', work);
    return ctx;
  }
  const [library, id, ...extra] = key.split('/');
  if (!library || !id || extra.length || ctx.blocked) throw Error();
  const allowed =
    library === '@live'
      ? ctx.live?.some((r) => r.id === id && !r.unavailable)
      : ctx.references.some((r) => r.library === library && r.key === id);
  if (!allowed) throw Error();
  const result = readerLookup(home, 'sources', { ...auth, library, key: id });
  if (result.pages.length !== 1 || result.pages[0].unavailable || context().revision !== ctx.revision)
    throw Error();
  recordUsage(d, 'sources', work);
  return { work, revision: ctx.revision, ...result };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(open(process.argv.slice(2)), null, 2));
  } catch {
    console.error(
      'Tactpin could not open this selection. Stop and refresh the brief in the original checkout, or ask the owner to run probe.',
    );
    process.exitCode = 1;
  }
}
