import test from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import {
  summarize,
  gzipBytes,
  idlePhase,
  scriptPaths,
} from './startup-metrics.mjs'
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

test('classifies the instant navigation starts', () => {
  assert.equal(idlePhase(10, undefined, undefined), 'before')
  assert.equal(idlePhase(20, 20, undefined), 'during')
  assert.equal(idlePhase(25, 20, 30), 'during')
  assert.equal(idlePhase(30, 20, 30), 'after')
})

test('counts completed application scripts separately from idle work', () => {
  const requests = [
    { path: '/assets/main.js', start: 1 },
    { path: '/assets/main.js', start: 2 },
    { path: '/assets/idle.js', start: 5 },
    { path: '/assets/style.css', start: 1 },
  ]
  assert.deepEqual(scriptPaths(requests, 5), ['/assets/main.js'])
  assert.deepEqual(scriptPaths(requests), [
    '/assets/main.js',
    '/assets/idle.js',
  ])
})
