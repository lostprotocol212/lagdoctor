import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeGameLog } from '../src/index.mjs';
test('detects tick stall and OOM', () => {
  const r = analyzeGameLog("Running 4500ms or 90 ticks behind\nOutOfMemoryError");
  assert.equal(r.maxStallMs, 4500);
  assert.equal(r.findings.length, 2);
});