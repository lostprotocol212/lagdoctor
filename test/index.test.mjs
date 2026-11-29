import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
  VERSION,
  analyzeGameLog,
  formatReport,
  generateCompletion,
  handleMcpMessage,
  readBoundedLogTail,
  recommendJvmFlags,
  shouldUseColor,
  toSarif,
} from '../src/index.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(ROOT, 'bin', 'lagdoctor.mjs');
const PAPER_FIXTURE = path.join(ROOT, 'test', 'fixtures', 'paper-stall.log');

test('detects Paper fixture stalls, line numbers, p95, spark URL, culprits & SARIF 2.1.0', () => {
  const sample = fs.readFileSync(PAPER_FIXTURE, 'utf8');
  const r = analyzeGameLog(sample, { filePath: 'test/fixtures/paper-stall.log' });
  assert.equal(r.detectedGame, 'minecraft');
  assert.equal(r.maxStallMs, 4500);
  assert.equal(r.metrics.p95StallMs, 4500);
  assert.deepEqual(r.metrics.sparkUrls, ['https://spark.lucko.me/abc123XY']);
  assert.ok(r.findings.some((f) => f.ruleId === 'LD-LAG-001' && f.line === 1));
  assert.ok(r.findings.some((f) => f.ruleId === 'LD-OOM-001' && f.line === 5));
  assert.doesNotMatch(JSON.stringify(r), /\bNVMe\b|\bddos\b/i);

  const sarif = toSarif(r);
  assert.equal(sarif.version, '2.1.0');
  assert.ok(sarif.runs[0].results.length >= 3);
});

test('detects FiveM hitches and calculates ZGC vs G1GC headroom', () => {
  const r = analyzeGameLog('[script:heavy_inventory] FXServer server thread hitch warning: timer interval of 2400 milliseconds');
  assert.equal(r.detectedGame, 'fivem');
  assert.deepEqual(r.metrics.culpritPluginsOrMods, ['heavy_inventory']);
  assert.match(formatReport(r, { color: false }), /p95 2400ms/);
  assert.equal(recommendJvmFlags({ ramGb: 8, javaVersion: 21 }).recommendedHeapGb, 6);
  assert.match(recommendJvmFlags({ ramGb: 16, javaVersion: 17 }).command, /UseG1GC/);
});

test('readBoundedLogTail tails multi-line log and respects ReDoS time limit', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lagdoctor-tail-'));
  const logFile = path.join(tmpDir, 'huge.log');
  try {
    fs.writeFileSync(logFile, 'INFO pad\n'.repeat(1500) + "WARN Can't keep up! Running 3200ms or 64 ticks behind\n", 'utf8');
    const tail = readBoundedLogTail(logFile, { maxBytes: 4096 });
    assert.equal(tail.truncated, true);
    assert.match(tail.text, /3200ms/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  const t0 = performance.now();
  analyzeGameLog(('Saving chunks ' + 'a'.repeat(15_000) + '\n').repeat(15));
  assert.ok(performance.now() - t0 < 100);
});

test('CLI NO_COLOR, --sarif, --fail-on, completions, and MCP handler work cleanly', () => {
  assert.equal(shouldUseColor({ env: { NO_COLOR: '1' }, stream: { isTTY: true } }), false);
  assert.equal(execFileSync(process.execPath, [BIN, '--version'], { encoding: 'utf8', timeout: 3000 }).trim(), VERSION);
  assert.match(generateCompletion('zsh'), /#compdef lagdoctor/);
  const sarifCli = JSON.parse(execFileSync(process.execPath, [BIN, PAPER_FIXTURE, '--sarif'], { encoding: 'utf8', timeout: 3000 }));
  assert.equal(sarifCli.version, '2.1.0');
  assert.throws(() => execFileSync(process.execPath, [BIN, PAPER_FIXTURE, '--fail-on', 'critical'], { timeout: 3000 }), (e) => e.status === 1);
  assert.equal(handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'ping' }).jsonrpc, '2.0');
  assert.equal(handleMcpMessage({ jsonrpc: '2.0', id: 2, method: 'nope' }).error.code, -32601);
});
