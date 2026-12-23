import assert from 'node:assert/strict'
import test from 'node:test'
import { Hono } from 'hono'
import { httpTelemetry } from '../../../src/api/http-telemetry'
import {
  createTelemetry,
  type SafeHttp,
} from '../../../src/observability/telemetry'
test('preserve stream and parent, ignore caller id and skip preflight', async () => {
  const app = new Hono(),
    spans: SafeHttp[] = [],
    statuses: number[] = []
  const telemetry = createTelemetry(() => {})
  app.use(
    '*',
    httpTelemetry({
      ...telemetry,
      http: {
        run(input, next) {
          spans.push(input)
          return next()
        },
        complete(s) {
          statuses.push(s)
        },
      },
    }),
  )
  app.post(
    '/chat/personalAssistant',
    () =>
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode('frames'))
            c.close()
          },
        }),
      ),
  )
  const traceparent = '00-0123456789abcdef0123456789abcdef-0123456789abcdef-01'
  const path = '/chat/personalAssistant?token=PRIVATE'
  await app.request(path, { method: 'OPTIONS' })
  assert.equal(spans.length, 0)
  const r = await app.request(path, {
    method: 'POST',
    headers: { traceparent, 'X-Request-Id': 'fake' },
  })
  assert.equal(await r.text(), 'frames')
  assert.equal(spans[0]?.traceparent, traceparent)
  assert.equal(r.headers.get('X-Request-Id'), spans[0]?.requestId)
  assert.notEqual(spans[0]?.requestId, 'fake')
  assert.deepEqual(statuses, [200])
  assert.doesNotMatch(JSON.stringify(spans), /PRIVATE/)
})
