import assert from 'node:assert/strict'
import test from 'node:test'
import { Hono } from 'hono'
import { httpTelemetry } from '../../../src/api/http-telemetry'
import { createTelemetry } from '../../../src/observability/telemetry'
test('preserve stream and request id, ignore caller id and skip preflight', async () => {
  const app = new Hono(),
    ids: string[] = []
  const telemetry = createTelemetry(() => {})
  app.use(
    '*',
    httpTelemetry({
      ...telemetry,
      bindRequest(id) {
        ids.push(id)
        throw Error('tracer failed')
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
  assert.equal(ids.length, 0)
  const r = await app.request(path, {
    method: 'POST',
    headers: { traceparent, 'X-Request-Id': 'fake' },
  })
  assert.equal(await r.text(), 'frames')
  assert.equal(ids.length, 1)
  assert.equal(r.headers.get('X-Request-Id'), ids[0])
  assert.notEqual(ids[0], 'fake')
  assert.doesNotMatch(JSON.stringify(ids), /PRIVATE/)
})
