#!/usr/bin/env node
import {
  VERSION,
  analyzeGameLog,
  formatReport,
  readBoundedLogTail,
  recommendJvmFlags,
  startMcpServer,
} from '../src/index.mjs';

const args = process.argv.slice(2);

function printHelp() {
  console.log(`lagdoctor v${VERSION} — Game server lag, CPU steal & crash log profiler

Usage:
  lagdoctor <logfile> [options]          Profile game console/latest.log (tails last 10 MB)
  cat latest.log | lagdoctor [options]   Profile log stream from stdin
  lagdoctor --flags [--ram 8]            Generate headroom-safe ZGC / G1GC launch flags
  lagdoctor --mcp                        Run lagdoctor as stdio MCP server

Options:
  --game <name>          Hint game engine (minecraft, fivem, rust, palworld, zomboid)
  --ram <gb>             Container/VM RAM in GB for JVM heap calculation (default 8)
  --java <version>       Java major version for GC flags (default 21)
  --json                 Emit structured JSON report
  --share                Emit copy-paste Markdown table for Discord / Reddit / GitHub
  --flags                Print recommended JVM flags only
  --version, -v          Print version
  --help, -h             Show help`);
}

function readOption(flag) {
  const idx = args.indexOf(flag);
  if (idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith('-')) return args[idx + 1];
  return undefined;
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
  startMcpServer();
} else if (args.includes('--flags')) {
  const rec = recommendJvmFlags({
    ramGb: Number(readOption('--ram')) || 8,
    javaVersion: Number(readOption('--java')) || 21,
  });
  if (args.includes('--json')) console.log(JSON.stringify(rec, null, 2));
  else console.log(`${rec.gcProfile} (${rec.recommendedHeapGb}G heap / ${rec.headroomGb}G OS headroom):\n${rec.command}`);
} else {
  const skipIndices = new Set();
  for (const f of ['--game', '--ram', '--java']) {
    const idx = args.indexOf(f);
    if (idx !== -1) {
      skipIndices.add(idx);
      skipIndices.add(idx + 1);
    }
  }
  const file = args.find((a, idx) => !skipIndices.has(idx) && !a.startsWith('-'));

  if (!file && process.stdin.isTTY) {
    printHelp();
    process.exit(0);
  }

  const { text } = readBoundedLogTail(file);
  const report = analyzeGameLog(text, {
    gameHint: readOption('--game'),
    ramGb: Number(readOption('--ram')) || 8,
    javaVersion: Number(readOption('--java')) || 21,
  });

  if (args.includes('--json')) {
    console.log(JSON.stringify(report, null, 2));
  } else if (args.includes('--share') || args.includes('--markdown')) {
    console.log(report.shareMarkdown);
  } else {
    console.log(formatReport(report));
  }
}
