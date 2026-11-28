import fs from 'node:fs';
import readline from 'node:readline';

export const VERSION = '1.1.0';
export const MAX_LOG_BYTES = 10 * 1024 * 1024;
export const MAX_LINE_BYTES = 2 * 1024 * 1024;

export function readBoundedLogTail(filePath, { maxBytes = MAX_LOG_BYTES } = {}) {
  if (filePath) {
    const stat = fs.statSync(filePath);
    if (stat.size <= maxBytes) {
      return { text: fs.readFileSync(filePath, 'utf8'), truncated: false, totalBytes: stat.size };
    }
    const fd = fs.openSync(filePath, 'r');
    try {
      const start = Math.max(0, stat.size - maxBytes);
      const buf = Buffer.allocUnsafe(maxBytes);
      const bytesRead = fs.readSync(fd, buf, 0, maxBytes, start);
      let slice = buf.toString('utf8', 0, bytesRead);
      const firstNewline = slice.indexOf('\n');
      if (firstNewline !== -1 && firstNewline < 4096) {
        slice = slice.slice(firstNewline + 1);
      }
      return { text: slice, truncated: true, totalBytes: stat.size };
    } finally {
      fs.closeSync(fd);
    }
  }

  const chunks = [];
  let total = 0;
  let truncated = false;
  const buf = Buffer.allocUnsafe(65536);
  while (true) {
    let bytesRead = 0;
    try {
      bytesRead = fs.readSync(0, buf, 0, buf.length, null);
    } catch (err) {
      if (err && err.code === 'EAGAIN') continue;
      break;
    }
    if (bytesRead <= 0) break;
    chunks.push(Buffer.from(buf.subarray(0, bytesRead)));
    total += bytesRead;
    while (total > maxBytes && chunks.length > 1) {
      const dropped = chunks.shift();
      total -= dropped.length;
      truncated = true;
    }
  }
  const combined = Buffer.concat(chunks);
  if (combined.length > maxBytes) {
    truncated = true;
    return { text: combined.subarray(combined.length - maxBytes).toString('utf8'), truncated, totalBytes: combined.length };
  }
  return { text: combined.toString('utf8'), truncated, totalBytes: total };
}

export function recommendJvmFlags({ ramGb = 8, javaVersion = 21 } = {}) {
  const safeContainerGb = Math.max(2, Math.min(256, Number(ramGb) || 8));
  const heapGb = safeContainerGb <= 2
    ? 1.5
    : safeContainerGb <= 4
      ? Math.max(2, safeContainerGb - 1)
      : Math.max(2, Math.floor(safeContainerGb * 0.75));
  const heapMb = Math.round(heapGb * 1024);
  const memArg = Number.isInteger(heapGb) ? `-Xms${heapGb}G -Xmx${heapGb}G` : `-Xms${heapMb}M -Xmx${heapMb}M`;

  const jVer = Number(javaVersion) || 21;
  const gcFlags = jVer >= 21
    ? '-XX:+UseZGC -XX:+ZGenerational -XX:+AlwaysPreTouch'
    : '-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:+AlwaysPreTouch -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40';

  const command = `java ${memArg} ${gcFlags} -Dlog4j2.formatMsgNoLookups=true -jar server.jar --nogui`;
  return {
    containerRamGb: safeContainerGb,
    recommendedHeapGb: heapGb,
    headroomGb: Math.round((safeContainerGb - heapGb) * 10) / 10,
    javaVersion: jVer,
    gcProfile: jVer >= 21 ? 'Generational ZGC (Java 21+)' : 'Aikar G1GC (Java <=20)',
    command,
  };
}

function detectGameFamily(lines, gameHint = '') {
  const hint = String(gameHint || '').toLowerCase();
  if (hint.includes('minecraft') || hint === 'mc') return 'minecraft';
  if (hint.includes('fivem') || hint.includes('redm')) return 'fivem';
  if (hint.includes('rust')) return 'rust';
  if (hint.includes('palworld')) return 'palworld';
  if (hint.includes('zomboid')) return 'project-zomboid';
  if (hint.includes('cs2') || hint.includes('csgo')) return 'cs2';
  if (hint.includes('ark')) return 'ark';
  if (hint.includes('valheim')) return 'valheim';

  for (const line of lines) {
    if (/\b(?:Paper|Purpur|Folia|Spigot|Bukkit|Server thread\/|net\.minecraft\.|spark)\b/i.test(line)) return 'minecraft';
    if (/\b(?:FXServer|citizen-server|txAdmin|server thread hitch warning)\b/i.test(line)) return 'fivem';
    if (/\b(?:Oxide|uMod|RustDedicated|ServerMgr)\b/i.test(line)) return 'rust';
    if (/\b(?:PalServer|PalWorldSettings)\b/i.test(line)) return 'palworld';
    if (/\b(?:Project Zomboid|zombie\.network|PZServer)\b/i.test(line)) return 'project-zomboid';
    if (/\b(?:Valheim server|ZSteamSocket)\b/i.test(line)) return 'valheim';
    if (/\b(?:ShooterGameServer|ArkApi)\b/i.test(line)) return 'ark';
    if (/\b(?:CS2|Counter-Strike 2|Source2)\b/i.test(line)) return 'cs2';
  }
  return 'generic';
}

const IGNORED_JAVA_PKGS = new Set(['mojang', 'papermc', 'spigotmc', 'bukkit', 'google', 'netty', 'apache', 'sun', 'java', 'jdk']);

export function analyzeGameLog(logText, options = {}) {
  const raw = String(logText ?? '');
  const splitLines = raw.split(/\r?\n/);
  const lines = splitLines.map((l) => (l.length > 8192 ? l.slice(0, 8192) : l));
  const detectedGame = detectGameFamily(lines, options.gameHint);
  const findings = [];
  const culprits = new Set();

  let worstTickBehindMs = null;
  let worstHitchMs = null;
  let errorCount = 0;
  let warnCount = 0;

  let sawOom = false;
  let sawGcPause = false;
  let sawDiskStall = false;
  let sawPortCollision = false;
  let sawSecurityVector = false;
  let sawStealOrWatchdog = false;

  for (const line of lines) {
    if (/\b(?:ERROR|FATAL|CRITICAL|OutOfMemoryError|SIGSEGV)\b/i.test(line)) errorCount += 1;
    else if (/\bWARN(?:ING)?\b/i.test(line)) warnCount += 1;

    const mcLag = line.match(/Running (\d{1,9})\s*ms or \d{1,9}\s*ticks behind/i);
    if (mcLag) {
      const ms = Number.parseInt(mcLag[1], 10);
      if (Number.isFinite(ms)) worstTickBehindMs = Math.max(worstTickBehindMs ?? 0, ms);
    }

    const fxHitch = line.match(/server thread hitch warning:\s*timer interval of (\d{1,9})\s*milliseconds/i);
    if (fxHitch) {
      const ms = Number.parseInt(fxHitch[1], 10);
      if (Number.isFinite(ms)) worstHitchMs = Math.max(worstHitchMs ?? 0, ms);
    }

    const scriptRef = line.match(/\[script:([a-zA-Z0-9_-]{2,48})\]/);
    if (scriptRef?.[1] && culprits.size < 12) culprits.add(scriptRef[1]);

    const eventPlugin = line.match(/Could not pass event [A-Za-z0-9_$.]{1,96} to ([A-Za-z0-9_-]{2,48})/);
    if (eventPlugin?.[1] && culprits.size < 12) culprits.add(eventPlugin[1]);

    const enableErr = line.match(/Error occurred while enabling ([A-Za-z0-9_-]{2,48}) v/);
    if (enableErr?.[1] && culprits.size < 12) culprits.add(enableErr[1]);

    const javaPkg = line.match(/\bat (?:com|org|io|net|dev|me)\.([a-zA-Z0-9_]{2,32})\.[a-zA-Z0-9_]{1,48}/);
    if (javaPkg?.[1] && !IGNORED_JAVA_PKGS.has(javaPkg[1].toLowerCase()) && culprits.size < 12) {
      culprits.add(`java-pkg:${javaPkg[1]}`);
    }

    if (/\b(?:OutOfMemoryError|Java heap space|GC overhead limit exceeded|Cannot allocate memory|oom-kill|Killed process)\b/i.test(line)) sawOom = true;
    if (/\b(?:UseSerialGC|UseParallelGC|Full GC \(Allocation Failure\)|stop-the-world)\b/i.test(line)) sawGcPause = true;
    if (/\b(?:No space left on device|ENOSPC|SQLite_BUSY|database is locked)\b/i.test(line) || /Saving chunks[^\r\n]{0,80}took (?:[1-9]\d{3,})ms/i.test(line)) sawDiskStall = true;
    if (/\b(?:FAILED TO BIND TO PORT|EADDRINUSE|Address already in use|Port is already in use)\b/i.test(line)) sawPortCollision = true;
    if (/\$\{(?:jndi|ldap|rmi):/i.test(line) || /txAdmin listening on 0\.0\.0\.0:40120/i.test(line) || /RCON running on 0\.0\.0\.0:25575/i.test(line)) sawSecurityVector = true;
    if (/\b(?:CPU steal|watchdog|ServerHangWatchdog|CSteamEngine::BMainLoop[^\r\n]{0,60}stalled)\b/i.test(line)) sawStealOrWatchdog = true;
  }

  const culpritList = [...culprits];
  const maxStallMs = Math.max(worstTickBehindMs ?? 0, worstHitchMs ?? 0);
  const likelyHostBottleneck = maxStallMs >= 2000 || sawStealOrWatchdog || sawDiskStall;

  if (maxStallMs >= 1500) {
    findings.push({
      id: 'tick-hitch-overload',
      severity: maxStallMs >= 4000 ? 'critical' : 'high',
      category: 'cpu-steal-or-tick-overload',
      title: `Main-thread stall (${maxStallMs}ms pause)`,
      evidence: worstTickBehindMs !== null
        ? `Server lagged ${worstTickBehindMs}ms behind wall clock (50ms tick budget).`
        : `Server main loop hitched for ${worstHitchMs}ms.`,
      blameSide: culpritList.length === 0 ? 'host-infrastructure' : 'plugin-or-mod',
      fix: detectedGame === 'minecraft'
        ? 'Run `/spark profiler start --timeout 60` and check host `%st` CPU steal (`vmstat 1 5`).'
        : 'Profile tick scripts (`resmon 1` in FiveM) and verify 0.0% host CPU steal (`vmstat 1 5`).',
    });
  }

  if (sawOom) {
    findings.push({
      id: 'memory-oom',
      severity: 'critical',
      category: 'gc-memory',
      title: 'JVM / System OOM exhaustion',
      evidence: 'Log contains `OutOfMemoryError`, GC overhead failure, or kernel `oom-kill`.',
      blameSide: 'jvm-runtime',
      fix: 'Leave 20-25% headroom below container RAM for Metaspace/OS cache and switch to Generational ZGC (Java 21+).',
    });
  }

  if (sawGcPause) {
    findings.push({
      id: 'gc-pause-flags',
      severity: 'high',
      category: 'gc-memory',
      title: 'Suboptimal garbage collector causing stop-the-world freezes',
      evidence: 'Legacy Serial/Parallel GC or Full GC allocation failure detected.',
      blameSide: 'jvm-runtime',
      fix: 'Switch to Java 21 Generational ZGC (`-XX:+UseZGC -XX:+ZGenerational`).',
    });
  }

  if (sawDiskStall) {
    findings.push({
      id: 'disk-fsync-stall',
      severity: 'high',
      category: 'disk-io',
      title: 'Disk fsync / SQLite main-thread stall or disk full',
      evidence: 'Detected slow world save, `SQLite_BUSY`, or `ENOSPC` in logs.',
      blameSide: 'host-infrastructure',
      fix: 'Move synchronous SQLite tables to async MariaDB (`oxmysql`) and verify free disk space / IOPS latency.',
    });
  }

  if (sawPortCollision) {
    findings.push({
      id: 'port-conflict',
      severity: 'high',
      category: 'network-port',
      title: 'Game listen port collision (`EADDRINUSE` / `FAILED TO BIND TO PORT`)',
      evidence: 'Another process already holds the configured TCP/UDP port.',
      blameSide: 'configuration',
      fix: 'Stop stale orphaned server processes (`witr --port <PORT>` or `npx portwhy`) before restart.',
    });
  }

  if (sawSecurityVector) {
    findings.push({
      id: 'game-security-vector',
      severity: 'critical',
      category: 'security',
      title: 'Log4j JNDI probe or public RCON/txAdmin exposure (`25575` / `40120`)',
      evidence: 'Detected `${jndi:...}` lookup string or wildcard `0.0.0.0` admin port binding.',
      blameSide: 'configuration',
      fix: 'Set `-Dlog4j2.formatMsgNoLookups=true`, bind admin ports to `127.0.0.1` / VPN, and drop unallowlisted traffic in UFW.',
    });
  }

  if (culpritList.length > 0) {
    findings.push({
      id: 'culprit-plugins-mods',
      severity: 'medium',
      category: 'plugin-or-mod',
      title: `Flagged plugin / script / mod candidates (${culpritList.length})`,
      evidence: `Matched: ${culpritList.join(', ')}`,
      blameSide: 'plugin-or-mod',
      fix: `Update or isolate ${culpritList.slice(0, 3).join(', ')} on a staging world backup.`,
    });
  }

  const penalty = findings.reduce(
    (s, f) => s + (f.severity === 'critical' ? 32 : f.severity === 'high' ? 18 : 10),
    0,
  );
  const score = Math.max(5, 100 - penalty);
  const jvm = recommendJvmFlags({ ramGb: options.ramGb || 8, javaVersion: options.javaVersion || 21 });

  const verdict = score < 50
    ? `Critical runtime instability (${findings.length} finding(s))`
    : score < 85
      ? `Actionable tick or memory bottlenecks found (${findings.length} finding(s))`
      : 'Log excerpt looks healthy.';

  const shareMarkdown = [
    `### LagDoctor Profile (${detectedGame.toUpperCase()} · Score ${score}/100)`,
    `- **Verdict:** ${verdict}`,
    `- **Lines Scanned:** ${lines.length} (${errorCount} errors, ${warnCount} warnings)`,
    maxStallMs > 0 ? `- **Worst Main-Thread Stall:** ${maxStallMs}ms` : '',
    culpritList.length ? `- **Flagged Candidates:** \`${culpritList.join('`, `')}\`` : '',
    '',
    ...(findings.length
      ? ['| Severity | Finding | Blame Layer |', '| --- | --- | --- |', ...findings.map((f) => `| ${f.severity.toUpperCase()} | ${f.title} | ${f.blameSide} |`)]
      : ['No critical crashes, hitches, or GC freezes detected in excerpt.']),
    '',
    '_Profiled with [lagdoctor](https://github.com/lostprotocol212/lagdoctor) · Web profiler: [serversareup.com/tools/game-log-analyzer](https://serversareup.com/tools/game-log-analyzer)_',
  ].filter(Boolean).join('\n');

  return {
    detectedGame,
    score,
    healthScore: score,
    verdict,
    likelyHostBottleneck,
    maxStallMs,
    metrics: {
      worstTickBehindMs,
      worstHitchMs,
      lineCount: lines.length,
      errorCount,
      warnCount,
      culpritPluginsOrMods: culpritList,
    },
    findings,
    zgcFlags: jvm.command,
    recommendedJvmFlags: jvm.command,
    shareMarkdown,
  };
}

export function formatReport(report, { color = process.stdout.isTTY } = {}) {
  const c = color
    ? {
        bold: (s) => `\x1b[1m${s}\x1b[0m`,
        red: (s) => `\x1b[31m${s}\x1b[0m`,
        yellow: (s) => `\x1b[33m${s}\x1b[0m`,
        green: (s) => `\x1b[32m${s}\x1b[0m`,
        cyan: (s) => `\x1b[36m${s}\x1b[0m`,
        dim: (s) => `\x1b[2m${s}\x1b[0m`,
      }
    : { bold: (s) => s, red: (s) => s, yellow: (s) => s, green: (s) => s, cyan: (s) => s, dim: (s) => s };

  const sc = report.score >= 85 ? c.green : report.score >= 50 ? c.yellow : c.red;
  const out = [
    `${c.bold('lagdoctor v' + VERSION)} — ${c.cyan(report.detectedGame.toUpperCase())} Runtime Profiler`,
    `Health Score : ${sc(`${report.score}/100`)} — ${report.verdict}`,
    `Stats        : ${report.metrics.lineCount} lines (${report.metrics.errorCount} errors, ${report.metrics.warnCount} warnings)${report.maxStallMs ? `, worst stall ${report.maxStallMs}ms` : ''}`,
    `Host Blame?  : ${report.likelyHostBottleneck ? c.yellow('Likely host CPU/disk contention (check %st steal)') : 'Unlikely (looks plugin/config driven)'}`,
    '',
  ];

  if (!report.findings.length) {
    out.push(c.green('[PASS] Zero critical stall, OOM, GC, or port-bind signatures detected.'));
  } else {
    for (const f of report.findings) {
      const tag = f.severity === 'critical' ? c.red('[CRITICAL]') : f.severity === 'high' ? c.yellow('[HIGH]') : c.cyan('[MEDIUM]');
      out.push(`${tag} ${c.bold(f.title)} ${c.dim(`[${f.blameSide}]`)}`);
      out.push(`           Fix: ${f.fix}`);
    }
  }

  out.push('');
  out.push(`${c.bold('Recommended JVM Launch Flags:')}`);
  out.push(`  ${report.recommendedJvmFlags}`);
  out.push('');
  out.push(c.dim('Browser profiler: https://serversareup.com/tools/game-log-analyzer · Free game hosting for active/starter communities: https://serversareup.com/free-game-servers'));
  return out.join('\n');
}

export const MCP_TOOLS = [
  {
    name: 'analyze_game_log',
    description: 'Diagnose Minecraft (Paper/Purpur/Folia/Spark), FiveM, Rust, Palworld & Project Zomboid logs for stalls, OOMs, GC freezes, culprits, and CPU steal.',
    inputSchema: {
      type: 'object',
      properties: {
        logText: { type: 'string', description: 'Console/latest.log excerpt to analyze.' },
        gameHint: { type: 'string', description: 'Optional game hint (minecraft, fivem, rust, palworld, project-zomboid).' },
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

export function handleMcpMessage(req) {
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
        serverInfo: { name: 'lagdoctor', version: VERSION },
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
      const report = analyzeGameLog(args.logText, { gameHint: args.gameHint, ramGb: args.ramGb });
      return { jsonrpc: '2.0', id: req.id ?? null, result: { content: [{ type: 'text', text: JSON.stringify(report, null, 2) }] } };
    }
    if (name === 'recommend_jvm_flags') {
      const rec = recommendJvmFlags({ ramGb: args.ramGb, javaVersion: args.javaVersion });
      return { jsonrpc: '2.0', id: req.id ?? null, result: { content: [{ type: 'text', text: JSON.stringify(rec, null, 2) }] } };
    }
    return {
      jsonrpc: '2.0',
      id: req.id ?? null,
      result: { content: [{ type: 'text', text: `Unknown tool: ${String(name)}` }], isError: true },
    };
  }
  if (!hasId) return null;
  return { jsonrpc: '2.0', id: req.id, error: { code: -32601, message: `Method not found: ${String(method)}` } };
}

export function startMcpServer({ input = process.stdin, output = process.stdout } = {}) {
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (Buffer.byteLength(trimmed, 'utf8') > MAX_LINE_BYTES) {
      output.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'JSON-RPC frame exceeds 2 MB limit' } })}\n`);
      return;
    }
    let req;
    try {
      req = JSON.parse(trimmed);
    } catch {
      output.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`);
      return;
    }
    const res = handleMcpMessage(req);
    if (res) output.write(`${JSON.stringify(res)}\n`);
  });
  return rl;
}
