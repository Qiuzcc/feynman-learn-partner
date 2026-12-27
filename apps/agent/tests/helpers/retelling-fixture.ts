import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer, request } from 'node:http'
import { gunzipSync } from 'node:zlib'
import { inArray } from 'drizzle-orm'
import { WebSocketServer } from 'ws'
import { createTelemetry } from '../../src/observability/telemetry'
import { startBackend } from '../../src/api/server'
import { user } from '../../src/db/schema'
import { openSpeech } from '../../src/services/speech'
import { prepareBackendDatabase, registerClient } from './backend'
import { createBailianFixture, startProviders } from './providers'

const [, , base, home] = process.argv
assert.ok(base && home && process.send)
for (const url of [base, home]) assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)

const pools = await prepareBackendDatabase()
const users: string[] = []
let providers: Awaited<ReturnType<typeof startProviders>> | undefined
let server: Awaited<ReturnType<typeof startBackend>> | undefined
const model = createServer()
const speech = new WebSocketServer({ host: '127.0.0.1', port: 0 })
try {
  await once(speech, 'listening')
  const address = speech.address()
  assert.ok(address && typeof address !== 'string')
  // 两个适配器都要收到非静音帧才返回字幕，停止时才确认末句。
  speech.on('connection', (socket, req) => {
    let heard = false
    if (req.url === '/bailian') {
      let task_id: string
      const reply = (event: string, sentence_end?: boolean) =>
        socket.send(
          JSON.stringify({
            header: { event, task_id },
            payload:
              sentence_end === undefined
                ? {}
                : {
                    output: {
                      sentence: {
                        sentence_id: 1,
                        sentence_end,
                        text: '首次讲解',
                      },
                    },
                  },
          }),
        )
      socket.on('message', (data: Buffer, binary) => {
        if (binary) {
          if (!heard && data.some(byte => byte !== 0)) {
            heard = true
            reply('result-generated', false)
          }
          return
        }
        const { header } = JSON.parse(data.toString())
        task_id = header.task_id
        if (header.action === 'run-task') {
          if (req.headers.authorization === 'Bearer invalid-key') {
            socket.send(
              JSON.stringify({
                header: {
                  event: 'task-failed',
                  task_id,
                  error_code: 'InvalidApiKey',
                  error_message: 'private-provider-detail',
                },
                payload: {},
              }),
            )
            return
          }
          return reply('task-started')
        }
        if (heard) reply('result-generated', true)
        reply('task-finished')
      })
      return
    }
    assert.equal(req.url, '/volcengine')
    assert.equal(req.headers['x-api-resource-id'], 'volc.seedasr.sauc.duration')
    socket.on('message', (data: Buffer) => {
      const last = data[1] === 0x22
      if (data[1] === 0x20) {
        if (heard || !gunzipSync(data.subarray(8)).some(byte => byte !== 0))
          return
        heard = true
      }
      const payload = Buffer.from(
        JSON.stringify(
          heard
            ? {
                result: {
                  utterances: [
                    {
                      start_time: 0,
                      end_time: 100,
                      definite: last,
                      text: '补充讲解',
                    },
                  ],
                },
              }
            : {},
        ),
      )
      const header = Buffer.from(
        last ? '1192100000000000' : '1190100000000000',
        'hex',
      )
      header.writeUInt32BE(payload.length, 4)
      socket.send(Buffer.concat([header, payload]))
    })
  })
  providers = await startProviders()
  const local = providers
  model.on('request', async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const { messages, stream, response_format } = JSON.parse(body)
    if (stream) {
      // 只有收到最终记忆且没有旧轮次反馈，聊天替身才响应。
      const prompt = JSON.stringify(messages)
      if (
        !prompt.includes('learningProgress') ||
        !prompt.includes('最终反馈') ||
        prompt.includes('首轮反馈') ||
        prompt.includes('补充讲解')
      )
        return res.writeHead(400).end()
    } else if (
      response_format?.type === 'json_object' &&
      messages.at(-1).content.includes('transcript')
    ) {
      const input = JSON.parse(messages.at(-1).content)
      const second = input.transcript.length === 2
      if (
        !input.markdown.includes('三次握手') ||
        !input.transcript[0].includes('客户端先发 SYN') ||
        (second &&
          (input.previous?.summary !== '首轮反馈' ||
            input.checklist?.[0]?.id !== 'p'))
      )
        return res.writeHead(400).end()
      const content = JSON.stringify({
        summary: second ? '最终反馈' : '首轮反馈',
        changes: second ? '补充了半关闭' : '',
        followUpQuestions: ['何时停止发送？'],
        knowledgePoints: [
          {
            id: 'p',
            name: '半关闭',
            status: second ? 'mastered' : 'unverified',
            reason: '根据当前讲解判断',
          },
        ],
      })
      res.setHeader('content-type', 'application/json')
      return res.end(
        JSON.stringify({
          id: 'reply',
          created: 1,
          model: 'mock-model',
          choices: [
            {
              index: 0,
              finish_reason: 'stop',
              message: { role: 'assistant', content },
            },
          ],
        }),
      )
    }
    const upstream = request(
      local.url + '/chat/completions',
      { method: 'POST' },
      reply => {
        res.writeHead(reply.statusCode!, reply.headers)
        reply.pipe(res)
      },
    )
    upstream.on('error', () => res.destroy())
    upstream.end(body)
  })
  model.listen(0, '127.0.0.1')
  await once(model, 'listening')
  const modelAddress = model.address()
  assert.ok(modelAddress && typeof modelAddress !== 'string')
  const modelUrl = 'http://127.0.0.1:' + modelAddress.port + '/v1'

  server = await startBackend({
    telemetry: createTelemetry(() => {}),
    pools,
    baseURL: base,
    origins: [base, home],
    secret: randomBytes(32).toString('hex'),
    encryptionKey: randomBytes(32).toString('base64'),
    registrationOpen: true,
    observabilityEnabled: false,
    runtimeFetch: createBailianFixture(modelUrl).fetchImpl,
    modelTester: async input =>
      input.models.map(({ modelId }) => ({ modelId, success: true })),
    openSpeech(config, emit, signal) {
      return openSpeech(
        {
          ...config,
          endpoint: 'ws://127.0.0.1:' + address.port + '/' + config.provider,
        },
        emit,
        signal,
      )
    },
  })
  const accounts = []
  for (let i = 0; i < 2; i++) {
    const { email, password, userId } = await registerClient(base)
    users.push(userId)
    accounts.push({ email, password, userId })
  }
  if (process.connected) {
    process.send({ base, accounts, modelUrl })
    await once(process, 'disconnect')
  }
} finally {
  try {
    await server?.close()
  } finally {
    speech.close()
    model.close()
    try {
      await providers?.close()
      if (users.length)
        await pools.db.delete(user).where(inArray(user.id, users))
    } finally {
      await pools.close()
    }
  }
}
