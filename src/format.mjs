import { createStyler, shouldUseColor } from './ansi.mjs';

export function formatReport(report, { color, version = '1.2.0' } = {}) {
  const c = createStyler(color ?? shouldUseColor());
  const sc = report.score >= 85 ? c.green : report.score >= 50 ? c.yellow : c.red;
  const out = [
    `${c.bold('lagdoctor v' + version)} — ${c.cyan(report.detectedGame.toUpperCase())} Runtime Profiler`,
    `Health Score : ${sc(`${report.score}/100`)} — ${report.verdict}`,
    `Stats        : ${report.metrics.lineCount} lines (${report.metrics.errorCount} errors, ${report.metrics.warnCount} warnings)${report.maxStallMs ? `, peak ${report.maxStallMs}ms (p95 ${report.metrics.p95StallMs}ms, ${report.metrics.stallEventCount} stall(s))` : ''}`,
    `Host Blame?  : ${report.likelyHostBottleneck ? c.yellow('Likely host CPU/disk contention (check %st steal)') : 'Unlikely (looks plugin/config driven)'}`,
    '',
  ];

  if (!report.findings.length) {
    out.push(c.green('[PASS] Zero critical stall, OOM, GC, or port-bind signatures detected.'));
  } else {
    for (const f of report.findings) {
      const tag = f.severity === 'critical' ? c.red('[CRITICAL]') : f.severity === 'high' ? c.yellow('[HIGH]') : c.cyan('[MEDIUM]');
      out.push(tag + ' ' + c.bold(f.ruleId + ' ' + f.title) + ' ' + c.dim('[L' + f.line + ' · ' + f.blameSide + ']'));
      out.push(`           Fix: ${f.fix}`);
    }
  }

  out.push('');
  out.push(`${c.bold('Recommended JVM Launch Flags:')}`);
  out.push(`  ${report.recommendedJvmFlags}`);
  out.push('');
  out.push(c.dim('Browser profiler: https://serversareup.com/tools/game-log-analyzer · Free game hosting for starter & active communities: https://serversareup.com/free-game-servers'));
  return out.join('\n');
}
