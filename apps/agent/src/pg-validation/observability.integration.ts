import assert from 'node:assert/strict'
import test from 'node:test'
import { createStudioService } from './service'
import { createValidationStorage } from './storage'

test('Agent 的 Trace、Metric 和关联 Log 只写观测库，重建后仍可查询', async () => {
  const { schema, createStore, appPool, observabilityPool, close } = createValidationStorage()
  try {
    const writer = createStore()
    const { mastra, observability } = await createStudioService(writer)
    assert.ok(observability)
    let traceId: string
    try {
      await writer.init()
      const result = await mastra.getAgent('pgValidation').generate('ping')
      assert.equal(result.text, 'pong')
      assert.ok(result.traceId)
      traceId = result.traceId
      await observability.flush()
    } finally {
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
