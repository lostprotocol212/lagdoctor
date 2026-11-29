export const VERSION = '1.2.0';
export { shouldUseColor, createStyler } from './ansi.mjs';
export { MAX_LOG_BYTES, MAX_LINE_BYTES, readBoundedLogTail } from './tail.mjs';
export { recommendJvmFlags } from './jvm.mjs';
export { analyzeGameLog } from './analyzer.mjs';
export { toSarif } from './sarif.mjs';
export { formatReport } from './format.mjs';
export { MCP_TOOLS, handleMcpMessage, startMcpServer } from './mcp.mjs';
export { generateCompletion } from './completions.mjs';
