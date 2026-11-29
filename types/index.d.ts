export declare const VERSION: string;
export declare const MAX_LOG_BYTES: number;

export interface JvmFlagsRecommendation {
  containerRamGb: number;
  recommendedHeapGb: number;
  headroomGb: number;
  javaVersion: number;
  gcProfile: string;
  command: string;
}

export interface LagFinding {
  ruleId: string;
  id: string;
  severity: 'critical' | 'high' | 'medium';
  category: string;
  file: string;
  line: number;
  title: string;
  evidence: string;
  blameSide: 'host-infrastructure' | 'jvm-runtime' | 'plugin-or-mod' | 'configuration';
  fix: string;
}

export interface LagDoctorReport {
  file: string;
  detectedGame: string;
  score: number;
  healthScore: number;
  verdict: string;
  likelyHostBottleneck: boolean;
  maxStallMs: number;
  metrics: {
    worstTickBehindMs: number | null;
    worstHitchMs: number | null;
    p95StallMs: number | null;
    stallEventCount: number;
    lineCount: number;
    errorCount: number;
    warnCount: number;
    culpritPluginsOrMods: string[];
    sparkUrls: string[];
  };
  findings: LagFinding[];
  zgcFlags: string;
  recommendedJvmFlags: string;
  shareMarkdown: string;
}

export declare function readBoundedLogTail(filePath?: string, opts?: { maxBytes?: number }): { text: string; truncated: boolean; totalBytes: number };
export declare function recommendJvmFlags(opts?: { ramGb?: number; javaVersion?: number }): JvmFlagsRecommendation;
export declare function analyzeGameLog(logText: string, options?: { gameHint?: string; ramGb?: number; javaVersion?: number; filePath?: string }): LagDoctorReport;
export declare function toSarif(report: LagDoctorReport, opts?: { version?: string }): Record<string, unknown>;
export declare function formatReport(report: LagDoctorReport, opts?: { color?: boolean; version?: string }): string;
export declare function handleMcpMessage(req: unknown, opts?: { version?: string }): Record<string, unknown> | null;
export declare function startMcpServer(opts?: { input?: NodeJS.ReadableStream; output?: NodeJS.WritableStream; version?: string }): unknown;
export declare function generateCompletion(shell: 'bash' | 'zsh' | 'fish' | 'pwsh'): string;
