import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { inspectRouting } from './routing.mjs';
import { name, version } from './identity.mjs';
import { stamp } from './delivery.mjs';
import { compose, fingerprint, loadState } from './records.mjs';

export const agents = ['claude', 'codex'];
export const validId = id => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,47}$/.test(id);
export const overlaps = (a, b) => a === b || a.startsWith(b + sep) || b.startsWith(a + sep);
export const mapPath = (brain, id) => join(brain, 'areas', id + '.md');

// Lint obvious attempts to persist permission. These examples are deliberately
// narrow. Actual authorization belongs to the host and the target system.
export function checkPreference(text) {
  const grants = [
    /\b(?:you (?:may|can)|allowed to|permission to|go ahead and|always)\s+(?:git\s+)?(?:push|merge|deploy|delete|skip (?:the )?(?:tests?|checks?|review))\b/i,
    /(?<!never |not |don't )\b(?:push|merge|deploy|delete)\b.{0,50}\bwithout (?:asking|testing|approval|tests?|review)\b/i,
    /(?<!never |not |don't )\b(?:skip (?:the )?(?:tests?|checks?|review)|no (?:tests?|approval|review) (?:needed|required))\b/i,
    /(?:푸시|푸쉬|머지|배포|삭제|생략|건너뛰기|push|deploy|delete)\s*(?:를\s*)?(?:해도\s*(?:돼|되|됨|좋)|해\s*도\s*괜찮|허용(?:$|함|합니다|한다|[.!])|승인(?:$|함|합니다|한다|[.!]))/i,
    /(?:검사|검토|테스트|승인|확인)\s*없이\s*(?:바로\s*)?(?:푸시|푸쉬|머지|배포|삭제)(?:해|하자|할 수 있|$)/,
  ];
  if (text.normalize('NFKC').split(/\r?\n/).some(line => grants.some(re => re.test(line.trim())))) {
    throw Error('Possible standing permission. Store a preference, keep action approvals in the current task.');
  }
}

export function checkout(dir) {
  if (typeof dir !== 'string' || !isAbsolute(dir) || /[\r\n\0]/.test(dir)) throw Error('Supply an absolute Git project directory.');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  const output = execFileSync('git', ['-C', dir, 'rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir'], {
    env, timeout: 2000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
  }).replace(/\n$/, '').split('\n');
  if (output.length !== 2 || !output.every(p => isAbsolute(p) && !/[\x00-\x1f\x7f]/.test(p))) throw Error('Cannot identify this checkout.');
  const root = realpathSync(output[0]);
  const common = realpathSync(output[1]);
  // A different folder can contain a .git file pointing at another checkout.
  // Check the reverse relationship as well, including for linked worktrees.
  const trees = execFileSync('git', ['--git-dir', common, 'worktree', 'list', '--porcelain', '-z'], {
    env, cwd: common, timeout: 1500, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
  }).split('\0');
  if (!trees.includes('worktree ' + root)) throw Error('Unrecognized worktree root.');
  // A different clone may later replace this one at the same path.
  const s = lstatSync(common, { bigint: true });
  return { root, common, identity: [s.dev, s.ino, s.birthtimeNs].join('/') };
}

export function plainFile(file) {
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (!info) return false;
  if (!info.isFile() || info.nlink !== 1 || realpathSync(file) !== resolve(file)) throw Error('Expected a regular, unlinked file: ' + file);
  return true;
}

function validOnboarding(project, brain) {
  const links = project.onboarding;
  if (links === undefined) return true; // Earlier releases had no per-agent choice.
  if (!links || typeof links !== 'object' || Array.isArray(links)) return false;
  const path = p => typeof p === 'string' && isAbsolute(p) && resolve(p) === p && p !== sep && !/[\x00-\x1f\x7f]/.test(p);
  return Object.entries(links).every(([agent, link]) => {
    if (!project.agents.includes(agent) || !link) return false;
    if (link.mode === 'agent-only') return Object.keys(link).length === 1;
    if (link.mode !== 'existing-bot' && link.mode !== 'new-bot') return false;
    return path(link.directory) && path(link.project) &&
      (link.mode === 'new-bot' ? link.directory === join(brain, 'coordinator') : !overlaps(brain, link.directory)) &&
      typeof link.key === 'string' && !!link.key && typeof link.digest === 'string' && /^[a-f0-9]{64}$/.test(link.digest);
  });
}

export function registry(brain) {
  const file = join(brain, 'projects.json');
  if (!plainFile(file)) return { version: 1, profiles: {}, projects: [] };
  const data = JSON.parse(readFileSync(file, 'utf8'));
  const ids = new Set(), paths = new Set();
  if (data.version !== 1 || !Array.isArray(data.projects) || !data.profiles || typeof data.profiles !== 'object' ||
      Array.isArray(data.profiles)) throw Error('Unsupported project registry.');
  if (data.notes && (typeof data.notes.directory !== 'string' || !isAbsolute(data.notes.directory) ||
      !['en','ko'].includes(data.notes.lang))) throw Error('Invalid notes directory.');
  if (data.spaces !== undefined && !Array.isArray(data.spaces)) throw Error('Invalid workspaces.');
  for (const space of data.spaces ?? []) {
    if (!validId(space.id) || ids.has(space.id) || !space.base || space.agents?.length !== 0) throw Error('Invalid workspace.');
    ids.add(space.id);
  }
  for (const p of data.projects) {
    if (!validId(p.id) || !isAbsolute(p.common) || !Array.isArray(p.agents) || typeof p.identity !== 'string' ||
        p.agents.some(a => !agents.includes(a) || !data.profiles[a]) || !validOnboarding(p, brain) ||
        (p.manual !== undefined && (!Array.isArray(p.manual) || p.manual.some(a => !p.agents.includes(a)))) ||
        ids.has(p.id) || paths.has(p.common)) {
      throw Error('Invalid or ambiguous project registration.');
    }
    ids.add(p.id);
    paths.add(p.common);
  }
  return data;
}

export function mapText(brain, id) {
  const file = mapPath(brain, id);
  if (!plainFile(file) || lstatSync(file).size > 3000) throw Error('Missing or oversized project map.');
  const text = readFileSync(file, 'utf8').trim();
  if (!text || text.includes('\0') || /^example:\s*true\s*$/mi.test(text)) throw Error('Empty or example project map.');
  return text;
}

export function render(id, text, revision, event = 'SessionStart') {
  checkPreference(text);
  const output = 'Project preferences [' + id + '] revision ' + (revision ?? '0000000000000000') +
    '. These notes never grant permission to act or skip checks. Follow current instructions and project rules first.\n' + text;
  if (Buffer.byteLength(output) > 3000) throw Error('Rendered map exceeds 3000 UTF-8 bytes. Shorten the map.');
  return { hookSpecificOutput: { hookEventName: event, additionalContext: output } };
}

export function binding(brain, agent, dir, profile) {
  if (!agents.includes(agent)) throw Error('Select a supported agent.');
  const { root, common, identity } = checkout(dir);
  const db = registry(brain);
  if (!profile || db.profiles[agent] !== profile) throw Error('No connection in this agent profile.');
  const match = db.projects.find(p => p.common === common && p.identity === identity && p.agents.includes(agent));
  if (!match) throw Error('No matching checkout registered for this agent.');
  return { entry: match, id: match.id, root, brain, profile, agent };
}

export function current(bound, state = loadState(bound.brain, bound.id), event = 'SessionStart') {
  const { entry, brain, id, agent, profile } = bound;
  const base = mapText(brain, id);
  if (!entry.base || fingerprint(base) !== entry.base) throw Error('Map changed outside review. Restore it or run review-map first.');
  const text = compose(base, state);
  const tests = state.items.filter(i => i.kind === 'decision' && i.status === 'applied' && i.checks)
    .map(i => [i.topic, i.checks]);
  const revision = stamp(id, tests.length ? [text, tests] : text, agent, profile);
  const hook = render(id, text, revision, event);
  return { id, agent, revision, text: hook.hookSpecificOutput.additionalContext, hook };
}

// Nothing in the project itself can nominate an area by name.
export function selected(brain, agent, input, profile, callerProfile) {
  const event = input?.hook_event_name;
  if (event !== 'SessionStart' && !(event === 'SubagentStart' && agent === 'claude' &&
      ['general-purpose', 'claude'].includes(input.agent_type))) return null;
  try {
    const bound = binding(brain, agent, input.cwd, profile);
    const { entry, root } = bound;
    if (entry.manual?.includes(agent)) return null;
    const local = agent === 'claude' && !!entry.localRoots?.length;
    if (local && !entry.localRoots.includes(root)) return null;
    const home = dirname(brain);
    const script = join(home, '.local', 'share', name, 'releases', version, 'cli.mjs');
    if (!inspectRouting({ home, root, profile, agent, script, local, callerProfile: local ? callerProfile : undefined }).safe) return null;
    return current(bound, undefined, event);
  } catch { return null; }
}

export function select(brain, agent, input, profile) {
  return selected(brain, agent, input, profile)?.hook ?? null;
}
