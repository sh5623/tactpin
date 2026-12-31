// Local stdio only. Registration, generation and role checks belong to the engine
// and are repeated by the bound callback on every call, including long sessions.
import { once } from 'node:events';
import { validateChecks } from './evaluate.mjs';
import { release } from './vault.mjs';

const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const string = x => typeof x === 'string' && x.trim().length > 0;
const field = { type: 'string', minLength: 1 };
const list = { type: 'array', items: field };
const checks = {
  type: 'object', additionalProperties: false, minProperties: 1,
  properties: {
    startsWith: field, endsWith: field, includes: list, excludes: list,
    before: { type: 'array', items: { ...list, minItems: 2, maxItems: 2 } },
  },
};
function tool(action, description, required = [], optional = {}) {
  const properties = Object.fromEntries(['work', ...required].map(k => [k, field]));
  return {
    name: 'tactpin_' + action, description,
    inputSchema: { type: 'object', additionalProperties: false, properties: { ...properties, ...optional }, required: ['work', ...required] },
  };
}
const tools = [
  tool('context', 'Read approved context for one registered work ID before starting a task.'),
  tool('propose', 'Submit a candidate rule for owner review. Use the same topic for competing alternatives.',
    ['topic', 'text'], { source: field, checks }),
  tool('delegate', 'Create one handoff for a registered recipient. Pass only its brief to that recipient. This does not send messages.',
    ['to', 'task'], { proposals: list, once: field, observed: field }),
  tool('verify', 'Check the unmodified answer against the assigned task and its applicable revision.', ['task', 'output']),
  tool('ack', 'Record receipt of the current work revision.', ['revision']),
  tool('sources', 'Retrieve a reviewed reference passage advertised by context.', ['library','key']),
  tool('health', 'Read review and verification metrics for one registered work ID.'),
  tool('capture', 'Save a private work memo for later review without changing guidance.', ['text'], { topic: field, source: field, requestId: { ...field, maxLength:128, pattern:'^[A-Za-z0-9][A-Za-z0-9._:-]*$' } }),
];

function valid(schema, args) {
  if (!object(args) || !schema.required.every(k => Object.hasOwn(args, k))) return false;
  for (const [key, value] of Object.entries(args)) {
    if (!Object.hasOwn(schema.properties, key)) return false;
    if (key === 'checks') {
      try { validateChecks(value); } catch { return false; }
    } else if (key === 'proposals') {
      if (!Array.isArray(value) || !value.every(string)) return false;
    } else if (!string(value)) return false;
  }
  return true;
}

const error = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
export function retryInfo(e) {
  return { code:e.code, message:e.code === 'TACTPIN_BUSY' ? 'Another update is in progress. Retry after it finishes, keeping the same request ID.' :
    'The request ID belongs to another memo.', retryable:!!e.retryable,
    ...(e.retryAfterMs ? {retryAfterMs:e.retryAfterMs} : {}) };
}
function session(call, version) {
  let phase = 'new';
  return message => {
    const { id, method, params = {} } = message ?? {};
    if (!object(message) || message.jsonrpc !== '2.0' || !string(method) ||
        (id !== undefined && typeof id !== 'string' && !Number.isSafeInteger(id))) {
      return error(null, -32600, 'Invalid request');
    }
    if (id === undefined) {
      // Notifications must never run tools, including those with side effects.
      if (method === 'notifications/initialized' && phase === 'starting') phase = 'ready';
      return;
    }
    const result = value => ({ jsonrpc: '2.0', id, result: value });
    const invalid = () => error(id, -32602, 'Invalid parameters');
    if (!object(params)) return invalid();
    if (method === 'ping') return result({});
    if (method === 'initialize') {
      if (phase !== 'new' || !string(params.protocolVersion)) return invalid();
      phase = 'starting';
      return result({
        protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0],
        capabilities: { tools: {} }, serverInfo: { name: 'tactpin', version },
      });
    }
    if (phase !== 'ready') return error(id, -32002, 'Initialize the connection first');
    if (method === 'tools/list') return result({ tools });
    if (method !== 'tools/call') return error(id, -32601, 'Method not found');
    const spec = tools.find(t => t.name === params.name);
    if (!spec || params.task !== undefined || !valid(spec.inputSchema, params.arguments)) return invalid();
    try {
      const answer = call(spec.name.slice('tactpin_'.length), params.arguments);
      return result({ content: [{ type: 'text', text: JSON.stringify(answer) }] });
    } catch (e) {
      if (['TACTPIN_BUSY','CAPTURE_ID_CONFLICT'].includes(e.code))
        return result({ isError: true, content:[{type:'text',text:JSON.stringify(retryInfo(e))}] });
      // Filesystem and engine errors can include private paths or draft text.
      return result({ isError: true, content: [{ type: 'text', text:
        'Tactpin rejected the request. Check the work ID, connection roles, current revision and task state locally before retrying.' }] });
    }
  };
}

// Bound memory even if a client never finishes a line. Continue at the next LF.
export async function serve(call, version = release) {
  const dispatch = session(call, version);
  const line = Buffer.alloc(1024 * 1024);
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  for await (const chunk of process.stdin) {
    let start = 0;
    while (start < chunk.length) {
      const lf = chunk.indexOf(10, start);
      const end = lf < 0 ? chunk.length : lf;
      if (size <= line.length) {
        chunk.copy(line, size, start, end);
        size += end - start;
      }
      if (lf < 0) break;
      start = lf + 1;
      let response;
      if (size > line.length) response = error(null, -32600, 'MCP line exceeds 1 MiB');
      else {
        try { response = dispatch(JSON.parse(utf8.decode(line.subarray(0, size)))); }
        catch { response = error(null, -32700, 'Parse error'); }
      }
      size = 0;
      if (response && !process.stdout.write(JSON.stringify(response) + '\n')) {
        await once(process.stdout, 'drain');
      }
    }
  }
}
