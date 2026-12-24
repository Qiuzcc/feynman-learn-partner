import { measures } from './apm-measures.mjs'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { withApmFixture } from './apm-fixture.mjs'

async function withModel(options, exercise) {
  const attempts = []
  const model = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    attempts.push(JSON.parse(Buffer.concat(chunks).toString()))
    if (attempts.at(-1).model.includes('SENTINEL_MODEL')) {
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
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(
      JSON.stringify({
        id: 'test',
        created: 123,
        model: 'unit-test',
        object: 'chat.completion',
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              content: 'PRIVATE_TEST_SENTINEL_REPLY',
            },
            finish_reason: 'stop',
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
    const result = await withApmFixture({ ...options, aiOrigin }, exercise)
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
