import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once, on } from 'node:events'
import test, { after, before } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { inArray } from 'drizzle-orm'
import WebSocket, { WebSocketServer } from 'ws'
import type { StreamEvent } from '@feynman-learn-partner/contracts'
import type { SpeechProvider } from '../../../src/schemas/settings'
import { prepareBackendDatabase, registerClient } from '../../helpers/backend'
import { startBackend } from '../../../src/api/server'
import { user } from '../../../src/db/schema'
import { sessionsFor } from '../../../src/services/retelling/sessions'
import { documentsFor } from '../../../src/services/document/documents'
import { openSpeech } from '../../../src/services/speech'

import { createTelemetry } from '../../../src/observability/telemetry'
import type { Signal } from '../../../src/observability/operation'

const signals: Signal[] = []
const url = 'http://127.0.0.1:4291'
const userIds: string[] = []
const providers = ['bailian', 'volcengine'] as const
let pools: Awaited<ReturnType<typeof prepareBackendDatabase>>
let server: Awaited<ReturnType<typeof startBackend>> | undefined
let upstream: WebSocketServer
let starts = 0
let mode: 'throw' | 'normal' | 'disconnect' | 'timeout' | 'mixed' = 'normal'

function simulate(socket: WebSocket, provider: string) {
  const behavior = mode
  if (provider === '/bailian') {
    let task_id: string
    function reply(event: string, sentence?: object) {
      socket.send(
        JSON.stringify({
          header: { event, task_id },
          payload: sentence ? { output: { sentence } } : {},
        }),
      )
    }
    socket.on('message', (data, binary) => {
      if (binary) {
        if (behavior === 'disconnect') return socket.terminate()
        return reply('result-generated', {
          sentence_id: 7,
          sentence_end: false,
          text: '临时',
        })
      }
      const { header } = JSON.parse(data.toString())
      task_id = header.task_id
      if (header.action === 'run-task') return reply('task-started')
      if (behavior === 'timeout') return
      for (let i = 0; i < 2; i++)
        reply('result-generated', {
          sentence_id: 7,
          sentence_end: true,
          text: '尾句',
        })
      reply('task-finished')
    })
  } else {
    socket.on('message', (data: Buffer) => {
      const last = data[1] === 0x22
      if (last && behavior === 'timeout') return
      if (data[1] === 0x20 && behavior === 'disconnect')
        return socket.terminate()
      const utterance = {
        start_time: 0,
        end_time: 100,
        definite: last,
        text: last ? '尾句' : '临时',
      }
      const mixed = [
        { ...utterance, definite: true, text: '甲句' },
        { start_time: 100, end_time: 150, definite: false, text: '乙句' },
      ]
      const payload = Buffer.from(
        JSON.stringify(
          data[1] === 0x10
            ? {}
            : {
                result: {
                  utterances:
                    behavior === 'mixed'
                      ? last
                        ? []
                        : mixed
                      : last
                        ? [utterance, utterance]
                        : [utterance],
                },
              },
        ),
      )
      const header = Buffer.from(
        last ? '1192100000000000' : '1190100000000000',
        'hex',
      )
      header.writeUInt32BE(payload.length, 4)
      socket.send(Buffer.concat([header, payload]))
    })
  }
}

before(async () => {
  pools = await prepareBackendDatabase()
  upstream = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await once(upstream, 'listening')
  const address = upstream.address()
  assert.ok(address && typeof address !== 'string')
  upstream.on('connection', (socket, req) => simulate(socket, req.url!))
  server = await startBackend({
    pools,
    telemetry: createTelemetry(signal => signals.push(signal)),
    baseURL: url,
    origins: [url],
    secret: 'backend-test-secret-at-least-32-characters',
    encryptionKey: randomBytes(32).toString('base64'),
    registrationOpen: true,
    openSpeech(config, emit, signal) {
      starts++
      if (mode === 'throw') throw new Error('fake socket failure')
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
})

after(async () => {
  await server?.close()
  upstream?.close()
  if (userIds.length)
    await pools.db.delete(user).where(inArray(user.id, userIds))
  await pools?.close()
})

async function draft(provider: SpeechProvider | null = 'bailian') {
  const { userId, cookie } = await registerClient(url)
  userIds.push(userId)
  const headers = { cookie, 'X-Expected-User-Id': userId, origin: url }
  if (provider) {
    const result = await fetch(url + '/settings/speech', {
      method: 'PUT',
      headers: {
        ...headers,
        'content-type': 'application/json',
        'if-match': '"0"',
      },
      body: JSON.stringify({
        provider,
        apiKey: 'synthetic-key',
        ...(provider === 'bailian' ? { workspaceId: 'test' } : {}),
      }),
    })
    assert.equal(result.status, 200)
  }
  const doc = await documentsFor({ userId }, pools.db).importMarkdown({
    fileName: '测试.md',
    content: '# 测试',
  })
  const store = sessionsFor({ userId }, pools.db)
  const { id, revision } = await store.create({
    documentId: doc.id,
    mode: 'closed',
  })
  const path = '/retellings/' + id + '/stream'
  const endpoint = url.replace('http', 'ws') + path
  const start = {
    type: 'start',
    expectedUserId: userId,
    revision,
    action: 'new',
  }
  const read = () => store.get(id)
  async function connect(
    input: object | null = start,
    target = endpoint,
    protocols: string[] = [],
  ) {
    const ws = new WebSocket(target, protocols, {
      origin: url,
      headers: { cookie },
    })
    await once(ws, 'open')
    const messages = on(ws, 'message', {
      signal: AbortSignal.timeout(15000),
      close: ['close'],
    })
    const next = async (): Promise<StreamEvent> => {
      const m = await messages.next()
      assert.ok(!m.done, '提前断开')
      return JSON.parse(m.value[0].toString())
    }
    if (input) ws.send(JSON.stringify(input))
    return { ws, next }
  }
  return { connect, read, endpoint, headers, path, start }
}

test('v2 优先协商，非法摘要不影响暂停，旧版保持原契约', async () => {
  for (const v2 of [true, false]) {
    const client = await draft()
    const { ws, next } = await client.connect(
      client.start,
      client.endpoint,
      v2 ? ['flp.retelling.v1', 'flp.retelling.v2'] : ['flp.retelling.v1'],
    )
    assert.equal(ws.protocol, v2 ? 'flp.retelling.v2' : 'flp.retelling.v1')
    const ready = await next()
    assert.equal(ready.type, 'ready')
    assert.equal('operationId' in ready, v2)
    ws.send(Buffer.alloc(640))
    assert.equal((await next()).type, 'partial')
    ws.send(
      JSON.stringify({
        type: 'stop',
        reason: 'pause',
        ...(v2 && { diagnostics: { unexpected: '字'.repeat(400) } }),
      }),
    )
    assert.equal((await next()).type, 'confirmed')
    assert.equal((await next()).type, 'stopped')
  }
})
async function record(
  client: Awaited<ReturnType<typeof draft>>,
  reason: 'pause' | 'segment',
  resume = false,
) {
  const { ws, next } = await client.connect(
    resume
      ? {
          ...client.start,
          action: 'resume',
          revision: (await client.read()).revision,
        }
      : client.start,
  )
  const ready = await next()
  assert.equal(ready.type, 'ready')
  ws.send(Buffer.alloc(resume ? 320 : 3200))
  const partial = await next()
  assert.equal(partial.type, 'partial')
  assert.equal((await client.read()).transcriptVersion, resume ? 1 : 0)
  ws.send(JSON.stringify({ type: 'stop', reason }))
  const confirmed = await next()
  assert.equal(confirmed.type, 'confirmed')
  assert.deepEqual(confirmed.segment, (await client.read()).segments.at(-1))
  const stopped = await next()
  assert.equal(stopped.type, 'stopped')
  assert.deepEqual(stopped.session, await client.read())
  assert.equal(stopped.session.streamState, reason)
  return [ready.type, partial.type, confirmed.type, stopped.type]
}

test('提交时尾句先落库再 stopped', async () => {
  for (const provider of providers) {
    const c = await draft(provider)
    const baseline = signals.length
    assert.deepEqual(await record(c, 'pause'), [
      'ready',
      'partial',
      'confirmed',
      'stopped',
    ])
    await record(c, 'segment', true)
    const emitted = signals.slice(baseline)
    const recognized = emitted.filter(s => s.operation === 'speech.recognize')
    assert.equal(recognized.length, 2)
    const streams = emitted.filter(s => s.operation === 'retelling.stream')
    assert.deepEqual(
      streams.map(s => s.speech?.forwardedBytes),
      [3200, 320],
    )
    for (const { speech } of streams) {
      assert.equal(speech?.quality, 'normal')
      assert.equal(speech.finals, 1)
      assert.equal(speech.saved, 1)
      assert.equal(speech.confirmed, 1)
      assert.equal(speech.done, true)
    }
    for (const signal of recognized) {
      assert.equal(signal.provider, provider)
      assert.equal(signal.outcome, 'succeeded')
      assert.ok(signal.operationId)
      assert.equal(
        emitted.filter(
          s =>
            s.operation === 'retelling.stream' &&
            s.operationId === signal.operationId,
        ).length,
        1,
      )
    }
    const saved = await c.read()
    assert.deepEqual(
      saved.segments.map(s => [s.text, s.durationMs]),
      [['尾句尾句', 110]],
    )
    assert.equal(saved.transcriptVersion, 2)
  }
})

test('同帧确认甲句和临时乙句后立即暂停，按识别顺序发送且仅甲句落库', async () => {
  mode = 'mixed'
  try {
    const c = await draft('volcengine')
    const { ws, next } = await c.connect()
    assert.equal((await next()).type, 'ready')
    ws.send(Buffer.alloc(3200))
    ws.send(JSON.stringify({ type: 'stop', reason: 'pause' }))
    const confirmed = await next()
    assert.equal(confirmed.type, 'confirmed')
    assert.equal(confirmed.segment.text, '甲句')
    assert.deepEqual(await next(), { type: 'partial', text: '乙句' })
    assert.deepEqual(await next(), { type: 'partial', text: '' })
    const stopped = await next()
    assert.equal(stopped.type, 'stopped')
    assert.deepEqual(
      stopped.session.segments.map(segment => segment.text),
      ['甲句'],
    )
    assert.deepEqual(stopped.session, await c.read())
  } finally {
    mode = 'normal'
  }
})

test('来源、身份或归属不符时不连接厂商', async () => {
  const a = await draft()
  const b = await draft()
  const empty = await draft(null)
  const count = signals.length
  const baseline = starts
  const { cookie } = a.headers
  for (const [target, headers] of [
    [a.endpoint, { cookie }],
    [a.endpoint, { cookie, origin: 'https://invalid.example' }],
    [a.endpoint, { origin: url }],
    [a.endpoint + '?user=invalid', { cookie, origin: url }],
    [a.endpoint + '/', { cookie, origin: url }],
    [a.endpoint.replace('/stream', '/%73tream'), { cookie, origin: url }],
    [a.endpoint, { cookie: 'session=invalid', origin: url }],
  ] as const) {
    const ws = new WebSocket(target, { headers })
    await assert.rejects(once(ws, 'open'), /Unexpected server response: 4/)
  }
  assert.equal((await fetch(url + a.path, { headers: a.headers })).status, 404)
  for (const [client, input, target] of [
    [a, b.start, a.endpoint],
    [a, a.start, b.endpoint],
    [a, { ...a.start, revision: 999 }, a.endpoint],
    [empty, empty.start, empty.endpoint],
    [a, null, a.endpoint],
  ] as const) {
    const { next } = await client.connect(input, target)
    assert.equal((await next()).type, 'error')
  }
  assert.equal(starts - baseline, 0)
  assert.ok(!signals.slice(count).some(s => s.operation === 'speech.recognize'))
  assert.equal((await empty.read()).streamState, 'idle')
})

test('打开供应商同步抛错只记录一次连接失败', async () => {
  const c = await draft()
  const baseline = signals.length
  mode = 'throw'
  try {
    const { next } = await c.connect()
    assert.equal((await next()).type, 'error')
    assert.deepEqual(
      signals
        .slice(baseline)
        .filter(s => s.operation === 'speech.recognize')
        .map(s => s.code),
      ['connection'],
    )
  } finally {
    mode = 'normal'
  }
})

test('登录失效后不保存尾句', async () => {
  const baseline = signals.length
  const c = await draft()
  const { ws, next } = await c.connect()
  assert.equal((await next()).type, 'ready')
  ws.send(Buffer.alloc(3200))
  assert.equal((await next()).type, 'partial')
  assert.equal(
    (
      await fetch(url + '/auth/sign-out', {
        method: 'POST',
        headers: c.headers,
      })
    ).status,
    200,
  )
  ws.send(JSON.stringify({ type: 'stop', reason: 'segment' }))
  assert.equal((await next()).type, 'error')
  assert.deepEqual(
    signals
      .slice(baseline)
      .filter(s => s.operation === 'speech.recognize')
      .map(s => s.outcome),
    ['succeeded'],
  )
  assert.deepEqual((await c.read()).segments, [])
  assert.equal((await c.read()).streamState, 'interrupted')
})

test('首帧不能是音频或 stop，未握手不得打开供应商连接', async () => {
  const c = await draft()
  const baseline = starts
  for (const input of [
    Buffer.alloc(320),
    JSON.stringify({ type: 'stop', reason: 'pause' }),
  ]) {
    const { ws, next } = await c.connect(null)
    ws.send(input)
    assert.deepEqual(await next(), { type: 'error', code: 'protocol' })
  }
  assert.equal(starts, baseline)
  assert.equal((await c.read()).streamState, 'idle')
})
test('重复 start、非法 PCM 与断开连接中断当前代', async () => {
  for (const input of [
    'start',
    '{',
    Buffer.alloc(3),
    Buffer.alloc(3202),
    null,
  ]) {
    const c = await draft()
    const { ws, next } = await c.connect()
    assert.equal((await next()).type, 'ready')
    const closed = once(ws, 'close')
    if (input === null) ws.terminate()
    else ws.send(input === 'start' ? JSON.stringify(c.start) : input)
    await closed
    for (let i = 0; i < 50 && (await c.read()).streamState === 'recording'; i++)
      await delay(20)
    assert.equal((await c.read()).streamState, 'interrupted')
  }
})

for (const behavior of ['disconnect', 'timeout'] as const) {
  test('两家上游异常中断录音 ' + behavior, async () => {
    const baseline = signals.length
    mode = behavior
    try {
      await Promise.all(
        providers.map(async p => {
          const c = await draft(p)
          const { ws, next } = await c.connect()
          assert.equal((await next()).type, 'ready')
          ws.send(Buffer.alloc(3200))
          if (behavior === 'timeout') {
            assert.equal((await next()).type, 'partial')
            ws.send(JSON.stringify({ type: 'stop', reason: 'pause' }))
          }
          assert.deepEqual(await next(), {
            type: 'error',
            code: behavior === 'timeout' ? 'timeout' : 'network',
          })
          assert.equal((await c.read()).streamState, 'interrupted')
        }),
      )
      const failures = signals
        .slice(baseline)
        .filter(s => s.operation === 'speech.recognize')
      assert.equal(failures.length, 2)
      assert.ok(
        failures.every(
          s =>
            s.outcome === 'failed' &&
            s.code ===
              (behavior === 'timeout' ? 'SPEECH_TIMEOUT' : 'connection'),
        ),
      )
    } finally {
      mode = 'normal'
    }
  })
}

test('旧连接中断不覆盖接管代次，也不报告数据库故障', async t => {
  const c = await draft()
  const old = await c.connect()
  assert.equal((await old.next()).type, 'ready')
  const current = await c.connect({
    ...c.start,
    revision: (await c.read()).revision,
  })
  assert.equal((await current.next()).type, 'ready')
  const report = t.mock.method(console, 'error', () => {})
  old.ws.send(JSON.stringify(c.start))
  assert.equal((await old.next()).type, 'error')
  assert.equal((await c.read()).streamState, 'recording')
  assert.equal(report.mock.callCount(), 0)
  current.ws.send(JSON.stringify({ type: 'stop', reason: 'pause' }))
  assert.equal((await current.next()).type, 'confirmed')
  assert.equal((await current.next()).type, 'stopped')
})

test('中断封存持续失败时有界重试并仅报告脱敏错误', async t => {
  const c = await draft()
  const { ws, next } = await c.connect()
  assert.equal((await next()).type, 'ready')
  const report = t.mock.method(console, 'error', () => {})
  const failed = t.mock.method(pools.db, 'transaction', async () => {
    throw new Error('synthetic-private-diagnostic')
  })
  ws.send(JSON.stringify(c.start))
  const event = await next()
  assert.ok(failed.mock.callCount() > 1 && failed.mock.callCount() <= 3)
  assert.equal(report.mock.callCount(), 1)
  assert.doesNotMatch(
    JSON.stringify([event, report.mock.calls[0]!.arguments]),
    /synthetic-private-diagnostic/,
  )
  assert.ok(
    report.mock.calls[0]!.arguments.every(value => typeof value === 'string'),
  )
})

test('服务关闭前等待所有连接清理，首次封存失败仍能中断落库', async t => {
  const clients = await Promise.all(
    providers.map(async p => {
      const c = await draft(p)
      const { next } = await c.connect()
      assert.equal((await next()).type, 'ready')
      return c
    }),
  )
  t.mock.method(
    pools.db,
    'transaction',
    async () => {
      throw new Error('temporary database error')
    },
    { times: 1 },
  )
  await server!.close()
  server = undefined
  for (const c of clients)
    assert.equal((await c.read()).streamState, 'interrupted')
})
