export function analyzeGameLog(logText) {
  const findings = [];
  let maxStallMs = 0;
  for (const m of String(logText).matchAll(/Running (\d+)\s*ms or \d+ ticks behind/gi)) maxStallMs = Math.max(maxStallMs, Number(m[1]));
  for (const m of String(logText).matchAll(/timer interval of (\d+)\s*milliseconds/gi)) maxStallMs = Math.max(maxStallMs, Number(m[1]));
  if (maxStallMs >= 1500) findings.push({ severity: 'critical', title: `Main-thread stall (${maxStallMs}ms)`, fix: 'Check host %st CPU steal & run /spark profiler start --timeout 60' });
  if (/OutOfMemoryError|oom-kill|Cannot allocate memory/i.test(logText)) findings.push({ severity: 'critical', title: 'JVM / System OOM exhaustion', fix: 'Switch to Generational ZGC and leave 20% RAM headroom' });
  if (/Saving chunks.*took (?:[1-9]\d{3,})ms|SQLite_BUSY/i.test(logText)) findings.push({ severity: 'high', title: 'Disk fsync / SQLite main-thread stall', fix: 'Use async DB driver & NVMe volume' });
  const score = Math.max(5, 100 - findings.length * 25);
  return { score, maxStallMs, findings, zgcFlags: 'java -Xms6G -Xmx6G -XX:+UseZGC -XX:+ZGenerational -Dlog4j2.formatMsgNoLookups=true -jar server.jar --nogui' };
}