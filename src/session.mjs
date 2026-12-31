// A missing launcher cannot warn a session. An independent, owner-initiated
// check must revalidate the route even when the last emission looks current.
import { join } from 'node:path';
import { digest, read } from './vault.mjs';
import { diagnoseLink } from './connectors.mjs';
import { renderBrief } from './brief.mjs';
import { readHint } from './reader.mjs';

export function outputPath(d, c, work) {
  return join(d.device, 'hook-' + digest([c.id, c.generation, work]) + '.json');
}

// Only report status. No path, profile, session ID, hook text or matching
// receipt leaves this check. A match is evidence of output, never of compliance.
export function checkSession(d, c, work, cwd, session, ctx) {
  const revision = ctx?.work === work ? ctx.revision : null;
  const result = (reason) => ({ ok: reason === null, reason, work, revision });
  if (!c || c.delivery !== 'hook' || !c.works?.includes(work) || !c.roles?.includes('read'))
    return result('unregistered-work');
  if (typeof session !== 'string' || !session.trim()) return result('missing-session');
  if (typeof cwd !== 'string' || !cwd) return result('invalid-directory');

  try {
    const { checkout } = diagnoseLink({ ...d, input: c, work, cwd });
    if (checkout?.status !== 'installed') return result(checkout?.reason ?? 'route-unavailable');
    if (checkout.work !== work) return result('wrong-work');
  } catch {
    return result('route-unavailable');
  }

  try {
    if (!revision || ctx.blocked || renderBrief(ctx, ctx.lang, readHint(c, ctx)).diagnostics.blocked)
      return result('blocked-guidance');
  } catch {
    return result('blocked-guidance');
  }

  let receipt;
  try {
    receipt = JSON.parse(read(outputPath(d, c, work), 4096));
  } catch {
    return result('missing-output');
  }
  if (receipt?.work !== work || !['SessionStart', 'SubagentStart'].includes(receipt.event))
    return result('invalid-output');
  if (receipt.checkout !== digest(cwd)) return result('checkout-mismatch');
  if (receipt.session !== digest(session)) return result('session-mismatch');
  if (receipt.revision !== revision) return result('stale-revision');
  return result(null);
}
