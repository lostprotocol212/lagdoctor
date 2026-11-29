import fs from 'node:fs';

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
      if (firstNewline !== -1 && firstNewline < 4096) slice = slice.slice(firstNewline + 1);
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
      total -= chunks.shift().length;
      truncated = true;
    }
  }
  const combined = Buffer.concat(chunks);
  if (combined.length > maxBytes) {
    return { text: combined.subarray(combined.length - maxBytes).toString('utf8'), truncated: true, totalBytes: combined.length };
  }
  return { text: combined.toString('utf8'), truncated, totalBytes: total };
}
