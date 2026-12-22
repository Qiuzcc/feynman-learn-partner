import { gzipSync } from 'node:zlib'
export function summarize(ms) {
  if (!ms.length) throw Error('No samples')
  const sorted = ms.toSorted((a, b) => a - b)
  const mid = (ms.length - 1) / 2
  return {
    median: (sorted[Math.floor(mid)] + sorted[Math.ceil(mid)]) / 2,
    p90: sorted[Math.ceil(ms.length * 0.9) - 1],
  }
}
export function gzipBytes(files) {
  let bytes = 0
  for (const body of files.values()) bytes += gzipSync(body).length
  return bytes
}

export function idlePhase(at, start, end) {
  if (start === undefined || at < start) return 'before'
  return end === undefined || at < end ? 'during' : 'after'
}

export function scriptPaths(requests, until = Infinity) {
  return [
    ...new Set(
      requests
        .filter(r => r.start < until && /^\/assets\/[\w.-]+\.js$/.test(r.path))
        .map(r => r.path),
    ),
  ]
}
