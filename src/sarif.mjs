const SEV_MAP = {
  critical: { level: 'error', score: '9.0' },
  high: { level: 'error', score: '7.2' },
  medium: { level: 'warning', score: '5.0' },
};

export function toSarif(report, { version = '1.2.0' } = {}) {
  const rulesMap = new Map();
  const findings = Array.isArray(report?.findings) ? report.findings : [];

  for (const f of findings) {
    const id = f.ruleId || f.id || 'LD-000';
    if (!rulesMap.has(id)) {
      const meta = SEV_MAP[f.severity] || SEV_MAP.medium;
      rulesMap.set(id, {
        id,
        name: f.id || id,
        shortDescription: { text: f.title },
        fullDescription: { text: `${f.evidence} Fix: ${f.fix}` },
        properties: { 'security-severity': meta.score },
      });
    }
  }

  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'lagdoctor',
            version,
            informationUri: 'https://github.com/lostprotocol212/lagdoctor',
            rules: [...rulesMap.values()],
          },
        },
        results: findings.map((f) => {
          const meta = SEV_MAP[f.severity] || SEV_MAP.medium;
          return {
            ruleId: f.ruleId || f.id || 'LD-000',
            level: meta.level,
            message: { text: `[${f.blameSide}] ${f.title} — ${f.fix}` },
            locations: [
              {
                physicalLocation: {
                  artifactLocation: { uri: String(f.file || report.file || 'latest.log').replace(/\\/g, '/') },
                  region: { startLine: Math.max(1, Number(f.line) || 1) },
                },
              },
            ],
          };
        }),
      },
    ],
  };
}
