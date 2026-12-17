import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { createIsolatedStorage } from '../../dev/studio/storage'

const response = await fetch('http://127.0.0.1:4199/api/agents/pgValidation/generate', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ messages: [{ role: 'user', content: 'ping' }] }),
  signal: AbortSignal.timeout(15000),
})
assert.equal(response.status, 200)
const { text, traceId } = await response.json()
assert.equal(text, 'pong')
assert.ok(traceId)

const { observabilityPool, schema, close } = createIsolatedStorage('studio')
try {
  const deadline = Date.now() + 15000
  for (;;) {
    const { rows: [signals] } = await observabilityPool.query(`
      SELECT EXISTS (SELECT FROM "${schema}".mastra_span_events WHERE "traceId" = $1) AS span,
             EXISTS (SELECT FROM "${schema}".mastra_metric_events WHERE "traceId" = $1
                     AND name = 'pg_validation.input_messages' AND value = 1) AS metric,
             EXISTS (SELECT FROM "${schema}".mastra_log_events WHERE "traceId" = $1
                     AND message = 'pg_validation.received') AS log`, [traceId])
    if (signals.span && signals.metric && signals.log) {
      console.log({ text, traceId, ...signals })
      break
    }
    assert.ok(Date.now() < deadline, JSON.stringify({ traceId, ...signals }))
    await delay(250)
  }
} finally {
  await close()
}
