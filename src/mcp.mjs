import readline from 'node:readline';
import { analyzeGameLog } from './analyzer.mjs';
import { recommendJvmFlags } from './jvm.mjs';
import { MAX_LINE_BYTES } from './tail.mjs';

export const MCP_TOOLS = [
  {
    name: 'analyze_game_log',
    description: 'Diagnose Minecraft (Paper/Purpur/Folia/Spark), FiveM, Rust, Palworld & Project Zomboid logs for stalls, OOMs, GC freezes, culprits, and CPU steal.',
    inputSchema: {
      type: 'object',
      properties: {
        logText: { type: 'string', description: 'Console/latest.log excerpt to analyze.' },
        gameHint: { type: 'string', description: 'Optional game hint (minecraft, fivem, rust, palworld, zomboid).' },
        ramGb: { type: 'number', description: 'Optional container/VM RAM in GB for heap headroom recommendation.' },
      },
      required: ['logText'],
    },
  },
  {
    name: 'recommend_jvm_flags',
    description: 'Generate container-safe Generational ZGC or Aikar G1GC launch flags leaving OS & Metaspace headroom.',
    inputSchema: {
      type: 'object',
      properties: {
        ramGb: { type: 'number', description: 'Container/VM RAM in GB (default 8).' },
        javaVersion: { type: 'number', description: 'Java major version (default 21).' },
      },
    },
  },
];

export function handleMcpMessage(req, { version = '1.2.0' } = {}) {
  if (!req || typeof req !== 'object' || Array.isArray(req)) {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
  }
  const hasId = req.id !== undefined && req.id !== null;
  const method = req.method;

  if (typeof method === 'string' && method.startsWith('notifications/')) return null;
  if (method === 'initialized') return null;
  if (method === 'ping') return hasId ? { jsonrpc: '2.0', id: req.id, result: {} } : null;

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id: req.id ?? null,
      result: {
        protocolVersion: req.params?.protocolVersion || '2025-03-26',
        serverInfo: { name: 'lagdoctor', version },
        capabilities: { tools: {} },
      },
    };
  }
  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id: req.id ?? null, result: { tools: MCP_TOOLS } };
  }
  if (method === 'tools/call') {
    const name = req.params?.name;
    const args = req.params?.arguments && typeof req.params.arguments === 'object' ? req.params.arguments : {};
    if (name === 'analyze_game_log') {
      if (typeof args.logText !== 'string') {
        return { jsonrpc: '2.0', id: req.id ?? null, result: { content: [{ type: 'text', text: 'Error: `logText` string is required' }], isError: true } };
      }
      return { jsonrpc: '2.0', id: req.id ?? null, result: { content: [{ type: 'text', text: JSON.stringify(analyzeGameLog(args.logText, { gameHint: args.gameHint, ramGb: args.ramGb }), null, 2) }] } };
    }
    if (name === 'recommend_jvm_flags') {
      return { jsonrpc: '2.0', id: req.id ?? null, result: { content: [{ type: 'text', text: JSON.stringify(recommendJvmFlags({ ramGb: args.ramGb, javaVersion: args.javaVersion }), null, 2) }] } };
    }
    return { jsonrpc: '2.0', id: req.id ?? null, result: { content: [{ type: 'text', text: `Unknown tool: ${String(name)}` }], isError: true } };
  }
  if (!hasId) return null;
  return { jsonrpc: '2.0', id: req.id, error: { code: -32601, message: `Method not found: ${String(method)}` } };
}

export function startMcpServer({ input = process.stdin, output = process.stdout, version = '1.2.0' } = {}) {
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (Buffer.byteLength(trimmed, 'utf8') > MAX_LINE_BYTES) {
      output.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'JSON-RPC frame exceeds 2 MB limit' } })}\n`);
      return;
    }
    let req;
    try { req = JSON.parse(trimmed); } catch {
      output.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`);
      return;
    }
    const res = handleMcpMessage(req, { version });
    if (res) output.write(`${JSON.stringify(res)}\n`);
  });
  return rl;
}
