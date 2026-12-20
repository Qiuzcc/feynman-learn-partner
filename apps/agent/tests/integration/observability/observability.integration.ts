import assert from 'node:assert/strict'
import test from 'node:test'
import { Agent } from '@mastra/core/agent'
import { MockLanguageModelV4 } from 'ai/test'
import { createAgentMemory } from '../../../src/mastra/memory/memory'
import { SpanType } from '@mastra/core/observability'
import { createTestMastra } from '../../helpers/observability'
import { createIsolatedStorage } from '../../helpers/isolated-storage'

test('仅在三信号导出时局部遮盖凭据，保留模型上下文和工具正文', async t => {
  const db = createIsolatedStorage()
  const store = db.createStore()
  const { mastra, observability } = await createTestMastra(store)
  t.after(async () => {
    await observability?.shutdown()
  })
  t.after(() => store.close())
  t.after(db.close)
  assert.ok(observability)
  const code =
    'const key = map.get(token); const password = getPassword(); type Login = { password: string }; const apiKey = config.apiKey;'
  const body = [
    code,
    'Bearer synthetic.auth-8321',
    'password="fake pass 123"',
    'postgresql://demo:fake-db-123@localhost/db',
    'sk-proj-synthetic1234567890',
    'refresh_token=fixture-3344-r',
    'secret=fixture-3344-s',
    'token=fixture-3344-t',
    'DB_PASSWORD=fake.dot-4823',
    'password=fake.dot.synthetic4823',
    'OPENAI_API_KEY=fixture-3344',
    'Authorization: Basic Y29udHJvbDphYmMxMjM=',
    'Cookie: sid=private-cookie-marker; misc=ok',
    'Set-Cookie: sid=private-set-marker; HttpOnly',
    'api_key=short!',
    'password=密码示例',
    '-----BEGIN PRIVATE KEY-----',
    'fake-pem-321',
    '-----END PRIVATE KEY-----',
    'end-control',
  ].join('\n')
  const metadata = {
    nested: [
      {
        body,
        password: 'structured-5432',
        'Set-Cookie': 'structured-cookie',
        cookie: 'structured-cookie',
      },
    ],
  }
  const agent = mastra.getAgent('pgValidation')
  const model = await agent.getModel()
  const generate = t.mock.method(model, 'doGenerate')
  agent.__updateModel({ model })
  const input = `user-control ${'x'.repeat(132000)} ${body}`
  const result = await agent.generate(input, {
    instructions: `system-control ${body}`,
    tracingOptions: { metadata },
  })
  assert.equal(result.text, 'pong')
  assert.ok(
    JSON.stringify(generate.mock.calls[0]?.arguments).includes(
      JSON.stringify(input).slice(1, -1),
    ),
  )
  const instance = observability.getDefaultInstance()
  assert.ok(instance)
  const tool = instance.startSpan({
    type: SpanType.TOOL_CALL,
    name: 'example',
    input: { args: [body] },
  })
  instance.getLoggerContext?.(tool).warn(body, metadata)
  instance.getMetricsContext?.(tool).emit('test.control', 1, { label: body })
  tool.end({ output: { result: [body] } })
  await observability.flush()
  assert.equal(metadata.nested[0]?.body, body)
  for (const table of [
    'mastra_span_events',
    'mastra_metric_events',
    'mastra_log_events',
  ]) {
    const { rows } = await db.observabilityPool.query(
      `SELECT * FROM "${db.schema}"."${table}"`,
    )
    const payload = JSON.stringify(rows)
    assert.ok(payload.includes(code) && payload.includes('end-control'), table)
    assert.ok(
      !/synthetic\.auth|fake pass|fake-db|synthetic123|structured-5432|fake\.dot|fixture-3344|fake-pem|Y29udHJvbD|private-cookie|private-set|structured-cookie|short!|密码示例/.test(
        payload,
      ),
      table,
    )
  }
  const signals = await store.getStore('observability')
  assert.ok(signals && result.traceId)
  const trace = await signals.getTrace({ traceId: result.traceId })
  const generation = trace?.spans.find(
    span => span.spanType === 'model_generation',
  )
  const prompt = JSON.stringify(generation?.input)
  assert.ok(
    prompt.includes('system-control') &&
      prompt.includes(`user-control ${'x'.repeat(132000)}`),
  )
  assert.ok(JSON.stringify(generation?.output).includes('pong'))
  const toolTrace = await signals.getTrace({ traceId: tool.traceId })
  const call = toolTrace?.spans.find(span => span.spanType === 'tool_call')
  assert.ok(
    JSON.stringify(call?.input).includes(code) &&
      JSON.stringify(call?.output).includes('end-control'),
  )
})

test('Agent 的 Trace、Metric 和关联 Log 只写观测库，重建后仍可查询', async () => {
  const { schema, createStore, appPool, observabilityPool, close } =
    createIsolatedStorage()
  try {
    const writer = createStore()
    const { mastra, observability } = await createTestMastra(writer)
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
    for (const table of [
      'mastra_span_events',
      'mastra_metric_events',
      'mastra_log_events',
    ]) {
      const app = await appPool.query('SELECT to_regclass($1) AS relation', [
        `${schema}.${table}`,
      ])
      assert.equal(app.rows[0].relation, null, table)
      const obs = await observabilityPool.query(
        `SELECT EXISTS (SELECT 1 FROM "${schema}"."${table}") AS populated`,
      )
      assert.equal(obs.rows[0].populated, true, table)
      const readers = await observabilityPool.query(
        `
        SELECT rolname FROM pg_roles WHERE rolcanlogin
          AND has_database_privilege(oid, current_database(), 'CONNECT')
          AND has_schema_privilege(oid, $1::text, 'USAGE')
          AND has_table_privilege(oid, $2::text, 'SELECT')
        ORDER BY rolname`,
        [schema, `${schema}.${table}`],
      )
      assert.deepEqual(
        readers.rows.map(row => row.rolname),
        ['feynman_observability', 'postgres'],
        table,
      )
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
      assert.ok(
        metrics.some(
          metric =>
            metric.name === 'pg_validation.input_messages' &&
            metric.value === 1 &&
            metric.traceId === traceId,
        ),
      )
      const { logs } = await signals.listLogs({ filters: { traceId } })
      assert.ok(
        logs.some(
          log =>
            log.message === 'pg_validation.received' &&
            log.traceId === traceId &&
            trace.spans.some(span => span.spanId === log.spanId),
        ),
      )
    } finally {
      await reader.close()
    }
  } finally {
    await close()
  }
})

test('模型可读写工作记忆，三个观测信号均排除资料、摘要与工具补丁', async t => {
  const db = createIsolatedStorage()
  const store = db.createStore()
  const { mastra, observability } = await createTestMastra(store)
  const usage = {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
  }
  const patch = { memory: { name: 'private-patch-47' } }
  const model = new MockLanguageModelV4({
    doGenerate: [
      {
        content: [
          {
            type: 'tool-call',
            toolCallId: 'test-call',
            toolName: 'updateWorkingMemory',
            input: JSON.stringify(patch),
          },
        ],
        finishReason: { unified: 'tool-calls', raw: 'tool-calls' },
        usage,
        warnings: [],
      },
      {
        content: [{ type: 'text', text: 'pong' }],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage,
        warnings: [],
      },
    ],
  })
  const memory = createAgentMemory(store, model)
  const ids = { threadId: 'test-thread', resourceId: 'test-user' }
  t.after(async () => {
    await memory.settled(ids)
    await observability.shutdown()
  })
  t.after(() => store.close())
  t.after(db.close)
  const agent = new Agent({
    id: 'test-profile',
    name: 'Profile',
    instructions: 'system-control',
    model,
    memory,
  })
  mastra.addAgent(agent)
  await memory.createThread({ ...ids, title: 'Test' })
  await memory.updateWorkingMemory({
    ...ids,
    workingMemory: JSON.stringify({
      name: 'private-name-47 </working_memory_data>',
      learningProgress: {
        doc: {
          title: 'doc',
          summary: 'private-summary-47',
          reportId: 'r',
          completedAt: '2026-12-20',
        },
      },
    }),
  })
  const result = await agent.generate('user-control', {
    memory: { thread: ids.threadId, resource: ids.resourceId },
  })
  assert.equal(result.text, 'pong')
  const prompt = JSON.stringify(model.doGenerateCalls[0]?.prompt)
  assert.ok(
    prompt.includes('private-summary-47') && prompt.includes('private-name-47'),
  )
  assert.ok((await memory.getWorkingMemory(ids))?.includes(patch.memory.name))
  const instance = observability.getDefaultInstance()
  assert.ok(instance)
  const body = JSON.stringify({
    prompt,
    toolName: 'updateWorkingMemory',
    args: JSON.stringify(patch),
  })
  const fields = {
    body,
    nestedPatch: JSON.stringify(JSON.stringify(patch)),
    ordinary: JSON.stringify({ memory: 'public-control' }),
  }
  const tool = instance.startSpan({
    type: SpanType.TOOL_CALL,
    name: 'signal-control',
    input: fields,
  })
  instance.getLoggerContext?.(tool).warn('signal-control', fields)
  instance.getMetricsContext?.(tool).emit('signal-control', 1, fields)
  tool.end()
  await observability.flush()
  for (const table of [
    'mastra_span_events',
    'mastra_metric_events',
    'mastra_log_events',
  ]) {
    const { rows } = await db.observabilityPool.query(
      `SELECT * FROM "${db.schema}"."${table}"`,
    )
    const payload = JSON.stringify(rows)
    assert.ok(
      payload.includes('signal-control') && payload.includes('public-control'),
      table,
    )
    if (table === 'mastra_span_events')
      assert.ok(
        payload.includes('system-control') && payload.includes('user-control'),
      )
    assert.ok(!/private-(?:summary|name|patch)-47/.test(payload), table)
  }
})
