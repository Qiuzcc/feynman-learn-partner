import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { testSpeechConnection } from './index'
import { openBailian } from './bailian'
import type { SpeechEvent } from './types'

const connect = vi.hoisted(() => vi.fn())
vi.mock('ws', () => ({ default: connect }))

const config = {
  provider: 'bailian',
  apiKey: 'synthetic-key',
  auth: 'Bearer',
  workspaceId: 'example',
  endpoint: 'wss://example.cn-beijing.maas.aliyuncs.com/api-ws/v1/inference',
  model: 'fun-asr-realtime',
} as const

beforeEach(() => {
  vi.useFakeTimers()
  connect.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
})

function mockSocket() {
  const socket = Object.assign(new EventEmitter(), {
    send: vi.fn(),
    close: vi.fn(),
    terminate: vi.fn(),
  })
  connect.mockImplementation(function () {
    return socket
  })
  return socket
}

function setup(controller = new AbortController()) {
  const socket = mockSocket()
  const events: SpeechEvent[] = []
  const stream = openBailian(
    config,
    event => events.push(event),
    controller.signal,
  )
  function command(index: number) {
    return JSON.parse(socket.send.mock.calls[index]?.[0] ?? '{}')
  }
  function receive(
    event: string,
    sentence?: object,
    task_id = command(0).header?.task_id,
  ) {
    socket.emit(
      'message',
      Buffer.from(
        JSON.stringify({
          header: { event, task_id },
          payload: sentence ? { output: { sentence } } : {},
        }),
      ),
      false,
    )
  }
  function start() {
    socket.emit('open')
    receive('task-started')
  }
  return { stream, socket, controller, events, command, receive, start }
}

it.each([
  ['task-started', undefined],
  ['task-failed', 'auth'],
  ['timeout', 'timeout'],
  ['abort', 'network'],
] as const)(
  '连接验证等待会话就绪且仅发送启动命令，结束后释放资源 %s',
  async (outcome, expected) => {
    const socket = mockSocket()
    const controller = new AbortController()
    const pending = testSpeechConnection(config, controller.signal)
    socket.emit('open')
    const { header } = JSON.parse(socket.send.mock.calls[0]![0])
    expect(header.action).toBe('run-task')
    if (outcome === 'timeout') vi.advanceTimersByTime(10_000)
    else if (outcome === 'abort') controller.abort()
    else
      socket.emit(
        'message',
        Buffer.from(
          JSON.stringify({
            header: {
              task_id: header.task_id,
              event: outcome,
              error_code: 'InvalidApiKey',
              error_message: config.apiKey,
            },
            payload: {},
          }),
        ),
        false,
      )
    expect(await pending).toBe(expected)
    expect(socket.send).toHaveBeenCalledOnce()
    expect(socket.terminate).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  },
)

it('工作空间请求被拒绝时提示用户检查配置', () => {
  const { socket, events } = setup()
  socket.emit('unexpected-response', {}, { statusCode: 404 })
  expect(events).toEqual([{ type: 'error', code: 'provider' }])
})

async function replayBailian() {
  const { stream, socket, events, receive, command } = setup()
  const pcm = new Uint8Array([1, 2, 3, 4])
  stream.send(pcm)
  socket.emit('open')
  stream.send(pcm)
  expect(events).toEqual([])
  expect(socket.send).toHaveBeenCalledTimes(1)
  expect(connect).toHaveBeenCalledWith(
    config.endpoint,
    expect.objectContaining({
      headers: { Authorization: 'Bearer synthetic-key' },
    }),
  )
  const task_id = command(0).header.task_id
  expect(task_id).toMatch(/^[0-9a-f]{32}$/)
  expect(command(0)).toEqual({
    header: { task_id, action: 'run-task', streaming: 'duplex' },
    payload: {
      task_group: 'audio',
      task: 'asr',
      function: 'recognition',
      model: 'fun-asr-realtime',
      input: {},
      parameters: { sample_rate: 16000, format: 'pcm' },
    },
  })
  receive('task-started', undefined, 'foreign-task')
  expect(events).toEqual([])
  receive('task-started')
  receive('task-started')
  stream.send(pcm)
  expect(socket.send.mock.calls[1]?.[0]).toEqual(pcm)
  receive('result-generated', { heartbeat: true, sentence_id: 0, text: '' })
  receive('result-generated', {
    sentence_id: 1,
    text: '第',
    sentence_end: false,
  })
  const first = { sentence_id: 1, text: '第一句', sentence_end: true }
  receive('result-generated', first)
  receive('result-generated', first)
  receive('result-generated', { ...first, sentence_end: false })
  const settled = vi.fn()
  const pending = stream.finish().then(settled)
  void stream.finish()
  stream.send(pcm)
  expect(socket.send).toHaveBeenCalledTimes(3)
  expect(command(2)).toEqual({
    header: { task_id, action: 'finish-task', streaming: 'duplex' },
    payload: { input: {} },
  })
  receive('result-generated', { ...first, sentence_id: 2, text: '尾句' })
  await Promise.resolve()
  expect(settled).not.toHaveBeenCalled()
  expect(events.slice(1)).toEqual([
    { type: 'partial', text: '第' },
    { type: 'final', key: '1', text: '第一句' },
    { type: 'final', key: '2', text: '尾句' },
  ])
  receive('task-finished')
  await pending
  receive('result-generated', { ...first, sentence_id: 3 })
  socket.emit('close')
  stream.abort()
  expect(socket.close).toHaveBeenCalledTimes(1)
  expect(socket.terminate).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
  return events.map(event => event.type)
}

it('等待就绪且收齐尾句才结束', async () =>
  expect(await replayBailian()).toEqual([
    'ready',
    'partial',
    'final',
    'final',
    'done',
  ]))

async function failHandshake() {
  const { stream, socket, events } = setup()
  socket.emit('unexpected-response', {}, { statusCode: 401 })
  socket.emit('error', new Error(config.apiKey))
  socket.emit('close')
  await stream.finish()
  expect(socket.terminate).toHaveBeenCalledTimes(1)
  expect(events).toHaveLength(1)
  return events[0]
}

it('拒绝鉴权后关闭且脱敏', async () =>
  expect(await failHandshake()).toEqual({ type: 'error', code: 'auth' }))

it.each(['connecting', 'starting', 'finishing'])(
  '超时释放连接 %s',
  async phase => {
    const { stream, socket, events, start } = setup()
    if (phase === 'starting') socket.emit('open')
    if (phase === 'finishing') start()
    const pending = phase === 'finishing' ? stream.finish() : undefined
    vi.runAllTimers()
    await pending
    expect(events.at(-1)).toEqual({ type: 'error', code: 'timeout' })
    expect(socket.terminate).toHaveBeenCalledTimes(1)
  },
)

it('取消收尾时忽略后续事件，释放一次', async () => {
  const { stream, socket, controller, events, start, receive } = setup()
  start()
  const pending = stream.finish()
  controller.abort()
  stream.abort()
  receive('task-finished')
  socket.emit('error', new Error(config.apiKey))
  await pending
  expect(events).toEqual([{ type: 'ready' }])
  expect(socket.terminate).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)
})

it('已取消时不建立连接', async () => {
  const controller = new AbortController()
  controller.abort()
  const { stream, events } = setup(controller)
  await stream.finish()
  expect(connect).not.toHaveBeenCalled()
  expect(events).toEqual([])
})

it.each(['protocol', 'network', 'provider'])(
  '故障只返回标准错误 %s',
  async code => {
    const { stream, socket, events, start, receive } = setup()
    start()
    if (code === 'protocol')
      socket.emit('message', Buffer.from(config.apiKey), false)
    if (code === 'provider') receive('task-failed')
    socket.emit('close', 1006, config.apiKey)
    await stream.finish()
    expect(events).toEqual([{ type: 'ready' }, { type: 'error', code }])
  },
)

it('就绪前不转发音频', () => {
  const { stream, socket } = setup()
  socket.emit('open')
  stream.send(new Uint8Array([0, 1]))
  expect(socket.send.mock.calls.map(([data]) => typeof data)).toEqual([
    'string',
  ])
  stream.abort()
})

it('finish 后仍会发送尾句，直到收到 task-finished', async () => {
  const { stream, start, receive, events } = setup()
  start()
  const pending = stream.finish()
  receive('result-generated', {
    sentence_id: 1,
    text: '补充',
    sentence_end: true,
  })
  expect(events.at(-1)).toEqual({ type: 'final', key: '1', text: '补充' })
  receive('task-finished')
  await pending
  expect(events.at(-1)).toEqual({ type: 'done' })
})

it('发送积压按未写出的 PCM 字节计，超过两秒中断', () => {
  const { stream, socket, events, start } = setup()
  start()
  for (let i = 0; i < 20; i++) stream.send(new Uint8Array(3200))
  socket.send.mock.calls[1]![1]()
  stream.send(new Uint8Array(3200))
  expect(events).toEqual([{ type: 'ready' }])
  stream.send(new Uint8Array(2))
  expect(events.at(-1)).toEqual({ type: 'error', code: 'network' })
  expect(socket.terminate).toHaveBeenCalledOnce()
})
