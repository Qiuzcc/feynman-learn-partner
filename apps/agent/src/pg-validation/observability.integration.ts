import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { text } from 'node:stream/consumers'
import test from 'node:test'
import { createValidationService } from './service'
import { createValidationStorage } from './storage'

test('HTTP Agent 的 Trace、Metric 和关联 Log 只写观测库，重建后仍可查询', async () => {
  const { schema, createStore, appPool, observabilityPool, close } = createValidationStorage()
  try {
    const writer = createStore()
    const { mastra, observability } = createValidationService(writer)
    const server = createServer(async (req, res) => {
      if (req.method !== 'POST' || req.url !== '/api/agents/pgValidation/generate') {
        res.writeHead(404).end()
        return
      }
      try {
        const { messages } = JSON.parse(await text(req))
        const result = await mastra.getAgent('pgValidation').generate(messages)
        res.end(JSON.stringify({ text: result.text, traceId: result.traceId }))
      } catch (error) {
        res.writeHead(500).end(String(error))
      }
    })
    let traceId: string
    try {
      await writer.init()
      server.listen(4199, '127.0.0.1')
      await once(server, 'listening')
      const response = await fetch('http://127.0.0.1:4199/api/agents/pgValidation/generate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{ role: 'user', content: 'ping' }] }),
      })
      const body = await response.text()
      assert.ok(response.ok, body)
      const result = JSON.parse(body)
      assert.equal(result.text, 'pong')
      traceId = result.traceId
      assert.ok(traceId)
      await observability.flush()
    } finally {
      server.close()
      await observability.shutdown()
      await writer.close()
    }
    for (const table of ['mastra_span_events', 'mastra_metric_events', 'mastra_log_events']) {
      const app = await appPool.query('SELECT to_regclass($1) AS relation', [`${schema}.${table}`])
      assert.equal(app.rows[0].relation, null, table)
      const obs = await observabilityPool.query(`SELECT EXISTS (SELECT 1 FROM "${schema}"."${table}") AS populated`)
      assert.equal(obs.rows[0].populated, true, table)
    }
    const reader = createStore()
    try {
      await reader.init()
      const signals = await reader.getStore('observability')
      assert.ok(signals)
      const trace = await signals.getTrace({ traceId })
      assert.ok(trace)
      assert.ok(trace.spans.some(span => span.spanType === 'agent_run'))
      assert.ok(trace.spans.some(span => span.parentSpanId))
      const { metrics } = await signals.listMetrics({})
      assert.ok(metrics.some(metric => metric.name === 'pg_validation.input_messages'
        && metric.value === 1 && metric.traceId === traceId))
      const { logs } = await signals.listLogs({ filters: { traceId } })
      assert.ok(logs.some(log => log.message === 'pg_validation.received' && log.traceId === traceId
        && trace.spans.some(span => span.spanId === log.spanId)))
    } finally {
      await reader.close()
    }
  } finally {
    await close()
  }
})
