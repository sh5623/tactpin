import { setTimeout as wait } from 'node:timers/promises';
import { join } from 'node:path';
import { interview } from './interviews.mjs';
import { refreshProject } from './workspace.mjs';

// A foreground loop with exactly the permissions of one previously approved sync.
export async function watchInterviews(options, brain, sleep = wait, emit = console.log) {
  const { interval = '60', watch, ...opts } = options;
  if (!watch || !/^\d{1,4}$/.test(interval) || Number(interval) < 5 || Number(interval) > 3600 ||
      ['queue-script','queueScript','close-policy','closePolicy','ack-conflict','ackConflict','sync','preview','disconnect','at','days','apply','confirm','due']
        .some(key => opts[key] !== undefined)) throw Error('Use --watch by itself with an optional 5–3600 second --interval.');
  const initial = interview(opts, brain).connection;
  if (!initial?.approval) throw Error('Approve an interview queue connection first.');
  for (;;) {
    // Recheck bot, executable, identity, registration and consent on every pass.
    try {
      const result = interview({ ...opts, sync: true, watchApproval: initial.approval }, brain);
      if (result.changed) result.warnings.push(...refreshProject(brain, result.project));
      emit(JSON.stringify(result));
    } catch (error) {
      if (error.code !== 'EEXIST' || error.path !== join(brain, '.setup-lock')) throw error;
      emit(JSON.stringify({ synced: false, busy: true, next: 'Retry on next tick. Inspect a persistent setup lock.' }));
    }
    await sleep(Number(interval) * 1000);
  }
}
