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
            message: { role: 'assistant', content: 'OK' },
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

export async function runAi() {
  const replies = []
  const result = await withModel({ enabled: false }, async ({ origin }) => {
    for (const route of ['direct', 'agent']) {
      const response = await fetch(origin + '/ai/' + route)
      replies.push(await response.text())
    }
  })
  assert.deepEqual(replies, ['OK', 'OK'])
  assert.equal(result.attempts.length, 2)
  assert.equal(result.spans.length, 0)
  assert.equal(
    result.metrics.length + result.traces.length + result.metadata.length,
    0,
  )
}
