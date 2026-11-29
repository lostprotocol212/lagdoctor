import { recommendJvmFlags } from './jvm.mjs';

const IGNORED_JAVA_PKGS = new Set(['mojang', 'papermc', 'spigotmc', 'bukkit', 'google', 'netty', 'apache', 'sun', 'java', 'jdk']);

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

function percentile(sorted, p) {
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export function analyzeGameLog(logText, options = {}) {
  const raw = String(logText ?? '');
  const lines = raw.split(/\r?\n/).map((l) => (l.length > 8192 ? l.slice(0, 8192) : l));
  const detectedGame = detectGameFamily(lines, options.gameHint);
  const filePath = options.filePath || 'latest.log';
  const findings = [];
  const culprits = new Set();
  const sparkUrls = new Set();
  const stallDurations = [];

  let worstTickBehindMs = null;
  let worstHitchMs = null;
  let errorCount = 0;
  let warnCount = 0;

  let stallLine = 1;
  let oomLine = null;
  let gcLine = null;
  let diskLine = null;
  let portLine = null;
  let secLine = null;
  let chunkDeadlockLine = null;
  let culpritFirstLine = null;
  let sawStealOrWatchdog = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineNo = i + 1;

    if (/\b(?:ERROR|FATAL|CRITICAL|OutOfMemoryError|SIGSEGV)\b/i.test(line)) errorCount += 1;
    else if (/\bWARN(?:ING)?\b/i.test(line)) warnCount += 1;

    const mcLag = line.match(/Running (\d{1,9})\s*ms or \d{1,9}\s*ticks behind/i);
    if (mcLag) {
      const ms = Number.parseInt(mcLag[1], 10);
      if (Number.isFinite(ms)) {
        stallDurations.push(ms);
        if (worstTickBehindMs === null || ms > worstTickBehindMs) {
          worstTickBehindMs = ms;
          stallLine = lineNo;
        }
      }
    }

    const fxHitch = line.match(/server thread hitch warning:\s*timer interval of (\d{1,9})\s*milliseconds/i);
    if (fxHitch) {
      const ms = Number.parseInt(fxHitch[1], 10);
      if (Number.isFinite(ms)) {
        stallDurations.push(ms);
        if (worstHitchMs === null || ms > worstHitchMs) {
          worstHitchMs = ms;
          stallLine = lineNo;
        }
      }
    }

    const sparkMatch = line.match(/https:\/\/spark\.lucko\.me\/[A-Za-z0-9_-]{4,32}/);
    if (sparkMatch && sparkUrls.size < 5) sparkUrls.add(sparkMatch[0]);

    const addCulprit = (name) => {
      if (culprits.size < 12) culprits.add(name);
      if (culpritFirstLine === null) culpritFirstLine = lineNo;
    };

    const scriptRef = line.match(/\[script:([a-zA-Z0-9_-]{2,48})\]/);
    if (scriptRef?.[1]) addCulprit(scriptRef[1]);

    const eventPlugin = line.match(/Could not pass event [A-Za-z0-9_$.]{1,96} to ([A-Za-z0-9_-]{2,48})/);
    if (eventPlugin?.[1]) addCulprit(eventPlugin[1]);

    const enableErr = line.match(/Error occurred while enabling ([A-Za-z0-9_-]{2,48}) v/);
    if (enableErr?.[1]) addCulprit(enableErr[1]);

    const javaPkg = line.match(/\bat (?:com|org|io|net|dev|me)\.([a-zA-Z0-9_]{2,32})\.[a-zA-Z0-9_]{1,48}/);
    if (javaPkg?.[1] && !IGNORED_JAVA_PKGS.has(javaPkg[1].toLowerCase())) addCulprit(`java-pkg:${javaPkg[1]}`);

    if (oomLine === null && /\b(?:OutOfMemoryError|Java heap space|GC overhead limit exceeded|Cannot allocate memory|oom-kill|Killed process)\b/i.test(line)) oomLine = lineNo;
    if (gcLine === null && (/\b(?:UseSerialGC|UseParallelGC|Full GC \(Allocation Failure\)|stop-the-world)\b/i.test(line) || /\[gc\][^\r\n]{0,60}Pause Full/i.test(line))) gcLine = lineNo;
    if (diskLine === null && (/\b(?:No space left on device|ENOSPC|SQLite_BUSY|database is locked)\b/i.test(line) || /Saving chunks[^\r\n]{0,80}took (?:[1-9]\d{3,})ms/i.test(line))) diskLine = lineNo;
    if (portLine === null && /\b(?:FAILED TO BIND TO PORT|EADDRINUSE|Address already in use|Port is already in use)\b/i.test(line)) portLine = lineNo;
    if (secLine === null && (/\$\{(?:jndi|ldap|rmi):/i.test(line) || /txAdmin listening on 0\.0\.0\.0:40120/i.test(line) || /RCON running on 0\.0\.0\.0:25575/i.test(line))) secLine = lineNo;
    if (chunkDeadlockLine === null && /\b(?:chunk system|RegionFileCache|Folia.*region.*stalled)\b/i.test(line)) chunkDeadlockLine = lineNo;
    if (/\b(?:CPU steal|watchdog|ServerHangWatchdog|CSteamEngine::BMainLoop[^\r\n]{0,60}stalled)\b/i.test(line)) sawStealOrWatchdog = true;
  }

  stallDurations.sort((a, b) => a - b);
  const p95StallMs = percentile(stallDurations, 95);
  const culpritList = [...culprits];
  const maxStallMs = Math.max(worstTickBehindMs ?? 0, worstHitchMs ?? 0);
  const likelyHostBottleneck = maxStallMs >= 2000 || sawStealOrWatchdog || diskLine !== null;

  if (maxStallMs >= 1500) {
    findings.push({
      ruleId: 'LD-LAG-001',
      id: 'tick-hitch-overload',
      severity: maxStallMs >= 4000 ? 'critical' : 'high',
      category: 'cpu-steal-or-tick-overload',
      file: filePath,
      line: stallLine,
      title: `Main-thread stall (${maxStallMs}ms peak across ${stallDurations.length} event(s))`,
      evidence: worstTickBehindMs !== null
        ? `Server lagged ${worstTickBehindMs}ms behind wall clock (50ms tick budget).`
        : `Server main loop hitched for ${worstHitchMs}ms.`,
      blameSide: culpritList.length === 0 ? 'host-infrastructure' : 'plugin-or-mod',
      fix: detectedGame === 'minecraft'
        ? 'Run `/spark profiler start --timeout 60` and check host `%st` CPU steal (`vmstat 1 5`).'
        : 'Profile tick scripts (`resmon 1` in FiveM) and verify 0.0% host CPU steal (`vmstat 1 5`).',
    });
  }

  if (oomLine !== null) {
    findings.push({
      ruleId: 'LD-OOM-001',
      id: 'memory-oom',
      severity: 'critical',
      category: 'gc-memory',
      file: filePath,
      line: oomLine,
      title: 'JVM / System OOM exhaustion',
      evidence: 'Log contains `OutOfMemoryError`, GC overhead failure, or kernel `oom-kill`.',
      blameSide: 'jvm-runtime',
      fix: 'Leave 20-25% headroom below container RAM for Metaspace/OS cache and switch to Generational ZGC (Java 21+).',
    });
  }

  if (gcLine !== null) {
    findings.push({
      ruleId: 'LD-GC-001',
      id: 'gc-pause-flags',
      severity: 'high',
      category: 'gc-memory',
      file: filePath,
      line: gcLine,
      title: 'Suboptimal garbage collector causing stop-the-world freezes',
      evidence: 'Legacy Serial/Parallel GC or Full GC pause detected.',
      blameSide: 'jvm-runtime',
      fix: 'Switch to Java 21 Generational ZGC (`-XX:+UseZGC -XX:+ZGenerational`).',
    });
  }

  if (diskLine !== null) {
    findings.push({
      ruleId: 'LD-DISK-001',
      id: 'disk-fsync-stall',
      severity: 'high',
      category: 'disk-io',
      file: filePath,
      line: diskLine,
      title: 'Disk fsync / SQLite main-thread stall or disk full',
      evidence: 'Detected slow world save, `SQLite_BUSY`, or `ENOSPC` in logs.',
      blameSide: 'host-infrastructure',
      fix: 'Move synchronous SQLite tables to async MariaDB (`oxmysql`) and verify free disk space / IOPS latency.',
    });
  }

  if (chunkDeadlockLine !== null) {
    findings.push({
      ruleId: 'LD-CHUNK-001',
      id: 'chunk-system-stall',
      severity: 'high',
      category: 'disk-io',
      file: filePath,
      line: chunkDeadlockLine,
      title: 'Chunk I/O or Folia region-ticking stall',
      evidence: 'Detected Paper chunk system / RegionFileCache / Folia region stall.',
      blameSide: 'host-infrastructure',
      fix: 'Check worker thread counts in `config/paper-global.yml` and pre-generate explored world borders.',
    });
  }

  if (portLine !== null) {
    findings.push({
      ruleId: 'LD-PORT-001',
      id: 'port-conflict',
      severity: 'high',
      category: 'network-port',
      file: filePath,
      line: portLine,
      title: 'Game listen port collision (`EADDRINUSE` / `FAILED TO BIND TO PORT`)',
      evidence: 'Another process already holds the configured TCP/UDP port.',
      blameSide: 'configuration',
      fix: 'Stop orphaned server processes (`npx portwhy` or `witr --port <PORT>`) before restart.',
    });
  }

  if (secLine !== null) {
    findings.push({
      ruleId: 'LD-SEC-001',
      id: 'game-security-vector',
      severity: 'critical',
      category: 'security',
      file: filePath,
      line: secLine,
      title: 'Log4j JNDI probe or public RCON/txAdmin exposure (`25575` / `40120`)',
      evidence: 'Detected `${jndi:...}` lookup string or wildcard `0.0.0.0` admin port binding.',
      blameSide: 'configuration',
      fix: 'Set `-Dlog4j2.formatMsgNoLookups=true`, bind admin ports to `127.0.0.1` / VPN, and lock UFW ingress.',
    });
  }

  if (culpritList.length > 0) {
    findings.push({
      ruleId: 'LD-PLUG-001',
      id: 'culprit-plugins-mods',
      severity: 'medium',
      category: 'plugin-or-mod',
      file: filePath,
      line: culpritFirstLine || 1,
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
    maxStallMs > 0 ? `- **Main-Thread Stalls:** ${stallDurations.length} event(s) · Peak ${maxStallMs}ms · p95 ${p95StallMs}ms` : '',
    culpritList.length ? `- **Flagged Candidates:** \`${culpritList.join('\`, \`')}\`` : '',
    sparkUrls.size ? `- **Spark Profiles:** ${[...sparkUrls].join(', ')}` : '',
    '',
    ...(findings.length
      ? ['| Severity | Line | Rule | Finding | Blame Layer |', '| --- | --- | --- | --- | --- |', ...findings.map((f) => `| ${f.severity.toUpperCase()} | L${f.line} | ${f.ruleId} | ${f.title} | ${f.blameSide} |`)]
      : ['No critical crashes, hitches, or GC freezes detected in excerpt.']),
    '',
    '_Profiled with [lagdoctor](https://github.com/lostprotocol212/lagdoctor) · Web profiler: [serversareup.com/tools/game-log-analyzer](https://serversareup.com/tools/game-log-analyzer)_',
  ].filter(Boolean).join('\n');

  return {
    file: filePath,
    detectedGame,
    score,
    healthScore: score,
    verdict,
    likelyHostBottleneck,
    maxStallMs,
    metrics: {
      worstTickBehindMs,
      worstHitchMs,
      p95StallMs,
      stallEventCount: stallDurations.length,
      lineCount: lines.length,
      errorCount,
      warnCount,
      culpritPluginsOrMods: culpritList,
      sparkUrls: [...sparkUrls],
    },
    findings,
    zgcFlags: jvm.command,
    recommendedJvmFlags: jvm.command,
    shareMarkdown,
  };
}
