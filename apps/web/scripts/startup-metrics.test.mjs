import test from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { summarize, gzipBytes } from './startup-metrics.mjs'
test('summarizes unsorted timings and refuses missing samples', () => {
  assert.deepEqual(summarize([10, 2, 3, 4, 5, 6, 7, 8, 9, 1]), {
    median: 5.5,
    p90: 9,
  })
  assert.throws(() => summarize([]))
})
test('counts a module once per URL', () => {
  const body = Buffer.from('chunk')
  assert.equal(
    gzipBytes(
      new Map([
        ['/a.js', body],
        ['/a.js', body],
      ]),
    ),
    gzipSync(body).length,
  )
})
