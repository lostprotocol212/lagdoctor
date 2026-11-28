#!/usr/bin/env node
import fs from 'node:fs';
import readline from 'node:readline';
import { analyzeGameLog } from '../src/index.mjs';
const args = process.argv.slice(2);
if (args.includes('--mcp')) {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    const req = JSON.parse(line);
    const respond = (result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: req.id ?? null, result }) + '\n');
    if (req.method === 'initialize') return respond({ protocolVersion: '2024-11-05', serverInfo: { name: 'lagdoctor', version: '1.0.0' }, capabilities: { tools: {} } });
    if (req.method === 'tools/list') return respond({ tools: [{ name: 'analyze_game_log', description: 'Diagnose Minecraft, FiveM, Rust & Palworld tick hitches, OOMs, and CPU steal', inputSchema: { type: 'object', properties: { logText: { type: 'string' } }, required: ['logText'] } }] });
    if (req.method === 'tools/call') return respond({ content: [{ type: 'text', text: JSON.stringify(analyzeGameLog(req.params?.arguments?.logText || ''), null, 2) }] });
  });
} else {
  const file = args.find((a) => !a.startsWith('-'));
  const raw = file ? fs.readFileSync(file, 'utf8') : fs.readFileSync(0, 'utf8');
  console.log(JSON.stringify(analyzeGameLog(raw), null, 2));
}