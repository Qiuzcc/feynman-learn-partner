import { measures } from './apm-measures.mjs'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { withApmFixture } from './apm-fixture.mjs'

async function withModel(options, exercise) {
  const attempts = []
  let pending
  const model = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    attempts.push(JSON.parse(Buffer.concat(chunks).toString()))
    const { model: id, messages } = attempts.at(-1)
    if (attempts.at(-1).stream) {
      pending = startStream(res)
      return
    }
    if (
      id === 'retry' &&
      attempts.filter(a => a.model === 'retry').length === 1
    ) {
      res.writeHead(429, {
        'content-type': 'application/json',
        'retry-after': '1',
      })
      res.end(
        JSON.stringify({ error: { message: 'PRIVATE_TEST_SENTINEL_RETRY' } }),
      )
      return
    }
    if (id.includes('SENTINEL_MODEL')) {
      res.writeHead(400, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          error: {
            message: 'PRIVATE_TEST_SENTINEL_ERROR',
            type: 'bad_request',
          },
        }),
      )
      return
    }
    const toolCall = id === 'tool' && !messages.some(m => m.role === 'tool')
    const content =
      {
        suggestions: JSON.stringify({ suggestions: ['one', 'two', 'three'] }),
        assessment: JSON.stringify({
          summary: 'ok',
          changes: '',
          followUpQuestions: [],
          knowledgePoints: [
            { id: 'a', name: 'a', reason: 'ok', status: 'mastered' },
          ],
        }),
        outline: 'PRIVATE_TEST_SENTINEL_OUTLINE',
        tool: 'PRIVATE_TEST_SENTINEL_RESULT',
      }[id] ?? 'PRIVATE_TEST_SENTINEL_REPLY'
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(
      JSON.stringify({
        id: 'test',
        created: 123,
        model: id,
        object: 'chat.completion',
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              content: toolCall ? null : content,
              ...(toolCall
                ? {
                    tool_calls: [
                      {
                        type: 'function',
                        id: 'call1',
                        function: {
                          name: 'lookup',
                          arguments: JSON.stringify({
                            key: 'PRIVATE_TEST_SENTINEL_TOOL_INPUT',
                          }),
                        },
                      },
                    ],
                  }
                : {}),
            },
            finish_reason: toolCall ? 'tool_calls' : 'stop',
          },
        ],
        usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 },
      }),
    )
  })
  model.listen(0, '127.0.0.1')
  await once(model, 'listening')
  try {
    const aiOrigin = 'http://127.0.0.1:' + model.address().port
    const result = await withApmFixture({ ...options, aiOrigin }, ctx =>
      exercise({ ...ctx, pending: () => pending }),
    )
    return { ...result, attempts }
  } finally {
    model.close()
    model.closeAllConnections()
  }
}

async function basic(options) {
  const replies = []
  const result = await withModel(options, async ({ origin }) => {
    for (const route of ['direct', 'agent']) {
      const response = await fetch(origin + '/ai/' + route)
      replies.push(await response.text())
    }
  })
  assert.deepEqual(replies, [
    'PRIVATE_TEST_SENTINEL_REPLY',
    'PRIVATE_TEST_SENTINEL_REPLY',
  ])
  assert.equal(result.attempts.length, 2)
  return result
}
function descendant(spans, span, root) {
  for (let i = 0; span && i < spans.length; i++) {
    if (span.traceId !== root.traceId) return false
    if (span.parent === root.spanId) return true
    span = spans.find(s => s.spanId === span.parent)
  }
  return false
}
function checkClean(result) {
  const artifacts = {
    logs: result.logs,
    spans: JSON.stringify(result.spans),
    ...Object.fromEntries(
      ['metrics', 'traces', 'metadata'].map(k => [k, Buffer.concat(result[k])]),
    ),
  }
  for (const [kind, payload] of Object.entries(artifacts)) {
    assert.ok(
      !payload.includes('PRIVATE_TEST_SENTINEL'),
      'sensitive AI data in ' + kind,
    )
  }
}

function modelMeasures(result) {
  return [...measures(result.metrics)].filter(m => m.labels.spanKind === 'LLM')
}
function totals(rows, meter) {
  const samples = rows.filter(r => !meter || r.labels.meterName === meter)
  assert.ok(
    samples.some(
      m => m.name === 'genai_calls_duration_seconds' && m.value >= 0,
    ),
  )
  const sum = (name, type) =>
    samples
      .filter(m => m.name === name && (!type || m.labels.usageType === type))
      .reduce((total, m) => total + m.value, 0)
  return {
    calls: sum('genai_calls_count'),
    input: sum('genai_llm_usage_tokens', 'input'),
    output: sum('genai_llm_usage_tokens', 'output'),
  }
}
export async function runAi() {
  await checkFlows({ source: true })
  await checkFlows({ source: true, enabled: false })
  await checkFlows({ source: false })
  await checkSampling()
  const result = await basic({ enabled: false })
  assert.equal(result.spans.length, 0)
  assert.equal(
    result.metrics.length + result.traces.length + result.metadata.length,
    0,
  )
  const failed = await withModel({ source: true }, async ({ origin }) =>
    assert.equal((await fetch(origin + '/ai/error')).status, 502),
  )
  checkClean(failed)
  assert.equal(failed.attempts.length, 1)
  assert.equal(
    modelMeasures(failed).find(m => m.name === 'genai_calls_error_count')
      ?.value,
    1,
  )
  const error = failed.spans.find(
    s => s.attributes['gen_ai.operation.name'] === 'chat',
  )
  assert.equal(error?.status.code, 2)
  assert.equal(error?.attributes['error.type'], 'AI_APICallError')
  for (const source of [true, false]) {
    const sample = await basic({ source })
    const { spans } = sample
    checkClean(sample)
    const rows = modelMeasures(sample)
    assert.deepEqual(totals(rows, 'vercel_ai'), {
      calls: 1,
      input: 11,
      output: 7,
    })
    assert.deepEqual(totals(rows, 'mastra'), { calls: 1, input: 11, output: 7 })
    assert.deepEqual(totals(rows), { calls: 2, input: 22, output: 14 })
    for (const route of ['direct', 'agent']) {
      const server = spans.find(
        s => s.kind === 1 && s.name === 'GET /ai/' + route,
      )
      assert.ok(server)
      const children = spans.filter(s => descendant(spans, s, server))
      const models = children.filter(
        s => s.attributes['gen_ai.operation.name'] === 'chat',
      )
      assert.equal(models.length, 1, route + ' model count')
      if (route === 'agent') {
        assert.equal(
          models[0].attributes['gen_ai.mastra.span_type'],
          'model_inference',
        )
        assert.ok(
          children.some(
            s => s.attributes['gen_ai.mastra.span_type'] === 'agent_run',
          ),
        )
      }
    }
  }
}

async function checkFlows(options) {
  const result = await withModel(options, async ({ origin, pending }) => {
    for (const mode of ['finish', 'cancel', 'error'])
      await exerciseStream(origin, pending, mode)
    async function get(route) {
      const r = await fetch(origin + '/ai/' + route)
      const body = await r.text()
      assert.equal(r.status, 200, route + ' ' + body.slice(0, 100))
      return body
    }
    assert.equal(await get('tool'), 'PRIVATE_TEST_SENTINEL_RESULT')
    if (options.source) {
      assert.equal(await get('suggestions'), '3')
      assert.equal(await get('assessment'), '1')
      assert.equal(await get('workflow'), 'PRIVATE_TEST_SENTINEL_OUTLINE')
    }
    assert.equal(await get('retry'), 'PRIVATE_TEST_SENTINEL_REPLY')
  })
  assert.equal(result.attempts.filter(a => a.stream).length, 3)
  assert.equal(result.attempts.filter(a => a.model === 'retry').length, 2)
  assert.equal(result.attempts.filter(a => a.model === 'tool').length, 2)
  if (options.enabled === false) return
  checkClean(result)
  const { spans } = result
  const toolRows = modelMeasures(result).filter(
    m => m.labels.modelName === 'tool',
  )
  assert.deepEqual(totals(toolRows), { calls: 2, input: 22, output: 14 })
  assert.equal(
    spans.filter(s => s.attributes['gen_ai.operation.name'] === 'execute_tool')
      .length,
    1,
  )
  const retry = spans.find(s => s.name === 'GET /ai/retry')
  assert.equal(
    spans.filter(
      s =>
        s.name === 'POST /v1/chat/completions' && descendant(spans, s, retry),
    ).length,
    2,
  )
  const stream = spans.find(s => s.name === 'GET /ai/stream')
  assert.ok(
    spans.some(
      s =>
        s.attributes['gen_ai.mastra.span_type'] === 'model_inference' &&
        descendant(spans, s, stream),
    ),
  )
  if (options.source) {
    const workflows = spans.filter(
      s => s.attributes['gen_ai.mastra.span_type'] === 'workflow_run',
    )
    const steps = spans.filter(
      s => s.attributes['gen_ai.mastra.span_type'] === 'workflow_step',
    )
    for (const id of ['generate-outline', 'generate-document']) {
      const step = steps.find(
        s =>
          s.name.includes(id) &&
          spans.some(
            call =>
              call.attributes['gen_ai.request.model'] === 'outline' &&
              descendant(spans, call, s),
          ),
      )
      assert.ok(
        step && workflows.some(w => descendant(spans, step, w)),
        id + ' missing model or workflow',
      )
    }
    for (const name of ['outline', 'suggestions', 'assessment']) {
      const calls = spans.filter(
        s =>
          s.attributes['gen_ai.request.model'] === name &&
          s.attributes['gen_ai.operation.name'] === 'chat',
      )
      assert.equal(calls.length, name === 'outline' ? 2 : 1, name)
    }
  }
}

function startStream(res) {
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  const closed = once(res, 'close')
  const write = (delta, finish_reason = null) =>
    res.write(
      'data: ' +
        JSON.stringify({
          id: 'test',
          model: 'unit-test',
          object: 'chat.completion.chunk',
          created: 123,
          choices: [{ index: 0, delta, finish_reason }],
        }) +
        '\n\n',
    )
  write({ role: 'assistant', content: 'first' })
  return {
    closed,
    finish(mode) {
      if (mode === 'error')
        res.write(
          'data: {"error":{"message":"simulated failure","type":"bad_request"}}\n\n',
        )
      else {
        write({ content: 'second' })
        write({}, 'stop')
      }
      res.end('data: [DONE]\n\n')
    },
  }
}
async function exerciseStream(origin, pending, mode) {
  const r = await fetch(origin + '/ai/stream', {
    signal: AbortSignal.timeout(8000),
  })
  assert.equal(r.status, 200)
  let text = ''
  let first = false
  const reader = r.body.getReader()
  while (true) {
    const { value: chunk, done } = await reader.read()
    if (done) break
    text += Buffer.from(chunk).toString()
    if (!first && text.includes('first')) {
      first = true
      if (mode === 'cancel') {
        await reader.cancel()
        await pending().closed
        return
      }
      pending().finish(mode)
    }
  }
  assert.ok(first)
  if (mode === 'error') assert.match(text, /"type":"error"/)
  else
    assert.deepEqual(
      [...text.matchAll(/"delta":"([^"]+)"/g)].map(m => m[1]),
      ['first', 'second'],
    )
}
async function checkSampling() {
  const ids = ['a', 'b', 'c'].map(ch => ch.repeat(32))
  const result = await withModel({ rootPercent: 0 }, async ({ origin }) => {
    await Promise.all(
      [...ids, null].map(async (id, i) => {
        const headers = id
          ? {
              traceparent:
                '00-' + id + '-' + 'd'.repeat(16) + (i === 2 ? '-00' : '-01'),
            }
          : {}
        const r = await fetch(origin + '/ai/direct', { headers })
        assert.equal(await r.text(), 'PRIVATE_TEST_SENTINEL_REPLY')
      }),
    )
  })
  checkClean(result)
  const calls = result.spans.filter(
    s => s.attributes['gen_ai.operation.name'] === 'chat',
  )
  assert.deepEqual(calls.map(s => s.traceId).sort(), ids.slice(0, 2))
  for (const call of calls)
    assert.ok(
      result.spans.some(s => s.kind === 1 && descendant(result.spans, call, s)),
    )
  console.log(
    'AI sampled 2 of 4, exported model metrics',
    totals(modelMeasures(result)),
  )
}
