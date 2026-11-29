#!/usr/bin/env node
import {
  VERSION,
  analyzeGameLog,
  formatReport,
  generateCompletion,
  readBoundedLogTail,
  recommendJvmFlags,
  shouldUseColor,
  startMcpServer,
  toSarif,
} from '../src/index.mjs';

const args = process.argv.slice(2);
const SEV_RANK = { critical: 3, high: 2, medium: 1, none: 0 };

function readOpt(flag) {
  const idx = args.indexOf(flag);
  if (idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith('-')) return args[idx + 1];
  return undefined;
}

function shouldFail(findings, threshold = 'none') {
  const min = SEV_RANK[String(threshold).toLowerCase()] ?? 0;
  if (min === 0) return false;
  return findings.some((f) => (SEV_RANK[f.severity] ?? 0) >= min);
}

function printHelp() {
  console.log(`lagdoctor v${VERSION} — Game server lag, CPU steal, GC & crash log profiler

Usage:
  lagdoctor <logfile> [options]          Profile game console/latest.log (tails last 10 MB)
  cat latest.log | lagdoctor [options]   Profile log stream from stdin
  lagdoctor --flags [--ram 8]            Generate headroom-safe ZGC / G1GC launch flags
  lagdoctor completion <shell>           Print bash, zsh, fish, or pwsh completion script
  lagdoctor --mcp                        Run lagdoctor as stdio MCP server

Options:
  --game <name>          Hint game engine (minecraft, fivem, rust, palworld, zomboid)
  --ram <gb>             Container/VM RAM in GB for JVM heap calculation (default 8)
  --java <version>       Java major version for GC flags (default 21)
  --fail-on <level>      Exit 1 on critical | high | medium (default: none)
  --json                 Emit structured JSON report
  --sarif                Emit SARIF 2.1.0 report for CI/GitHub
  --share                Emit copy-paste Markdown table
  --no-color             Disable ANSI color (also honors NO_COLOR)
  --quiet, -q            Suppress terminal report when score >= 85
  --flags                Print recommended JVM flags only
  --version, -v          Print version
  --help, -h             Show this help`);
}

if (args.includes('--version') || args.includes('-v')) {
  console.log(VERSION);
  process.exit(0);
}
if (args.includes('--help') || args.includes('-h')) {
  printHelp();
  process.exit(0);
}
if (args.includes('--mcp')) {
  startMcpServer({ version: VERSION });
} else if (args.includes('--flags')) {
  const rec = recommendJvmFlags({
    ramGb: Number(readOpt('--ram')) || 8,
    javaVersion: Number(readOpt('--java')) || 21,
  });
  if (args.includes('--json')) console.log(JSON.stringify(rec, null, 2));
  else console.log(`${rec.gcProfile} (${rec.recommendedHeapGb}G heap / ${rec.headroomGb}G OS headroom):\n${rec.command}`);
} else {
  const skipIndices = new Set();
  for (const f of ['--game', '--ram', '--java', '--fail-on']) {
    const idx = args.indexOf(f);
    if (idx !== -1) { skipIndices.add(idx); skipIndices.add(idx + 1); }
  }
  const positionals = args.filter((a, idx) => !skipIndices.has(idx) && !a.startsWith('-'));
  if (positionals[0] === 'completion') {
    if (!positionals[1]) {
      console.error('Usage: lagdoctor completion <bash|zsh|fish|pwsh>');
      process.exit(2);
    }
    try { process.stdout.write(generateCompletion(positionals[1])); }
    catch (err) { console.error(err.message); process.exit(2); }
    process.exit(0);
  }

  const file = positionals[0];
  if (!file && process.stdin.isTTY) {
    printHelp();
    process.exit(0);
  }

  const { text } = readBoundedLogTail(file);
  const report = analyzeGameLog(text, {
    filePath: file || 'stdin',
    gameHint: readOpt('--game'),
    ramGb: Number(readOpt('--ram')) || 8,
    javaVersion: Number(readOpt('--java')) || 21,
  });

  const noColor = args.includes('--no-color');
  const quiet = args.includes('--quiet') || args.includes('-q');

  if (args.includes('--sarif')) console.log(JSON.stringify(toSarif(report, { version: VERSION }), null, 2));
  else if (args.includes('--json')) console.log(JSON.stringify(report, null, 2));
  else if (args.includes('--share') || args.includes('--markdown')) console.log(report.shareMarkdown);
  else if (!quiet || report.findings.length > 0) console.log(formatReport(report, { color: shouldUseColor({ noColor }), version: VERSION }));

  if (shouldFail(report.findings, readOpt('--fail-on') || 'none')) {
    process.exitCode = 1;
  }
}
