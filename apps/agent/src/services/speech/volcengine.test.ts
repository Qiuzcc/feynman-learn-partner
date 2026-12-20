import { EventEmitter } from 'node:events'
import { gunzipSync, gzipSync } from 'node:zlib'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SpeechConfig } from '../settings/settings-types'
import { openSpeech } from './index'
import type { SpeechEvent } from './types'

const connect = vi.hoisted(() => vi.fn())
vi.mock('ws', () => ({ default: connect }))

const config = {
  provider: 'volcengine',
  apiKey: 'synthetic-key',
  auth: 'X-Api-Key',
  resourceId: 'volc.seedasr.sauc.duration',
  endpoint: 'wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_async',
  model: 'bigmodel',
} as const

// Independent wire samples: sequenced ACK, unsequenced JSON, gzip with sequence -4.
const ack = Buffer.from('1191100000000001000000027b7d', 'hex')
const first = Buffer.concat([
  Buffer.from('119010000000005e', 'hex'),
  Buffer.from(
    '{"result":{"utterances":[{"start_time":0,"end_time":720,"text":"第一句","definite":true}]}}',
  ),
])
const last = Buffer.concat([
  Buffer.from('11931100fffffffc0000007f', 'hex'),
  Buffer.from(
    'H4sIAAAAAAAAE6tWKkotLs0pUbKqViotKUktSsxLTi1WsoquViouSSwqiS/JzE1VsjLQUUrNS4FyzI0MdJRKUitKlKyUnq9Z82RHw9P+pUo6SimpaZl5mSWpSlYlRaWptTqoRlgYoBhiaGKBasquHqymxNbWAgBChKHipAAAAA==',
    'base64',
  ),
])

beforeEach(() => {
  connect.mockReset()
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

function setup(settings: SpeechConfig = config) {
  const socket = Object.assign(new EventEmitter(), {
    send: vi.fn(),
    close: vi.fn(),
    terminate: vi.fn(),
  })
  connect.mockImplementation(function () {
    return socket
  })
  const controller = new AbortController()
  const events: SpeechEvent[] = []
  const stream = openSpeech(
    settings,
    event => events.push(event),
    controller.signal,
  )
  const receive = (frame: Buffer) => socket.emit('message', frame, true)
  socket.emit('open')
  return { stream, events, socket, receive, controller }
}

function response(value: object) {
  const payload = Buffer.from(JSON.stringify(value))
  const header = Buffer.from('1190100000000000', 'hex')
  header.writeUInt32BE(payload.length, 4)
  return Buffer.concat([header, payload])
}

async function finalTextsFromFrames() {
  const { stream, receive, events, socket } = setup()
  receive(ack)
  receive(
    response({
      result: {
        utterances: [
          { start_time: 0, end_time: 120, definite: false, text: '第' },
        ],
      },
    }),
  )
  receive(first)
  receive(first)
  const settled = vi.fn()
  const pending = stream.finish().then(settled)
  await Promise.resolve()
  expect(
    events.filter(event => event.type === 'final').map(event => event.text),
  ).toEqual(['第一句'])
  expect(settled).not.toHaveBeenCalled()
  receive(last)
  socket.emit('close')
  await pending
  const finals = events.filter(event => event.type === 'final')
  expect(events.map(event => event.type)).toEqual([
    'ready',
    'partial',
    'final',
    'final',
    'done',
  ])
  expect(new Set(finals.map(event => event.key)).size).toBe(2)
  expect(socket.close).toHaveBeenCalledOnce()
  return finals.map(event => event.text)
}

it('全量包重复分句只确认一次', async () =>
  expect(await finalTextsFromFrames()).toEqual(['第一句', '第二句']))

async function malformedFrame() {
  const { stream, receive, events, socket } = setup()
  receive(ack)
  receive(first.subarray(0, -1))
  receive(first)
  socket.emit('close')
  await stream.finish()
  expect(socket.terminate).toHaveBeenCalledOnce()
  const error = events.find(event => event.type === 'error')
  return { code: error?.code, fallbacks: connect.mock.calls.length - 1 }
}

it('坏帧中止且不切换厂商', async () =>
  expect(await malformedFrame()).toMatchObject({
    code: 'protocol',
    fallbacks: 0,
  }))

it.each(['volc.seedasr.sauc.duration', 'volc.seedasr.sauc.concurrent'])(
  '使用所选资源，等待首包响应再发送 PCM，末包只发送一次 %s',
  async resourceId => {
    const { stream, receive, events, socket } = setup({ ...config, resourceId })
    expect(connect).toHaveBeenCalledWith(
      config.endpoint,
      expect.objectContaining({
        headers: expect.objectContaining({
          'X-Api-Key': config.apiKey,
          'X-Api-Resource-Id': resourceId,
          'X-Api-Connect-Id': expect.any(String),
          'X-Api-Request-Id': expect.any(String),
        }),
      }),
    )
    const pcm = new Uint8Array([1, 2, 3, 4])
    stream.send(pcm)
    expect(events).toEqual([])
    expect(socket.send).toHaveBeenCalledOnce()
    receive(ack)
    stream.send(pcm)
    const pending = stream.finish()
    void stream.finish()
    stream.send(pcm)
    expect(socket.send).toHaveBeenCalledTimes(3)
    function payload(index: number, prefix: string) {
      const frame: Buffer = socket.send.mock.calls[index]![0]
      expect(frame.subarray(0, 4).toString('hex')).toBe(prefix)
      expect(frame.readUInt32BE(4)).toBe(frame.length - 8)
      return gunzipSync(frame.subarray(8))
    }
    expect(JSON.parse(payload(0, '11101100').toString())).toMatchObject({
      audio: { format: 'pcm', codec: 'raw', rate: 16000, bits: 16, channel: 1 },
      request: {
        model_name: 'bigmodel',
        show_utterances: true,
        result_type: 'full',
      },
    })
    expect(payload(1, '11200100')).toEqual(Buffer.from(pcm))
    expect(payload(2, '11220100')).toHaveLength(0)
    receive(Buffer.from('11921000000000027b7d', 'hex'))
    await pending
    expect(events).toEqual([{ type: 'ready' }, { type: 'done' }])
    expect(vi.getTimerCount()).toBe(0)
  },
)

it('未定尾部整体替换，同文不同时间的分句分别确认', () => {
  const { stream, receive, events } = setup()
  receive(ack)
  const a = { start_time: 0, end_time: 120, definite: false, text: '对' }
  const b = { ...a, start_time: 140, end_time: 260 }
  receive(response({ result: { utterances: [a] } }))
  receive(response({ result: { utterances: [a, b] } }))
  receive(response({ result: { utterances: [{ ...a, definite: true }, b] } }))
  receive(
    response({
      result: {
        utterances: [
          { ...a, definite: true },
          { ...b, definite: true },
        ],
      },
    }),
  )
  expect(events.slice(1)).toEqual([
    { type: 'partial', text: '对' },
    { type: 'partial', text: '对对' },
    { type: 'final', text: '对', key: expect.any(String) },
    { type: 'partial', text: '对' },
    { type: 'final', text: '对', key: expect.any(String) },
  ])
  stream.abort()
})

it('全量结果撤回临时分句时清空尾部', () => {
  const { stream, receive, events } = setup()
  receive(ack)
  const sentence = { start_time: 0, end_time: 120, definite: false, text: '对' }
  receive(response({ result: [{ utterances: [sentence] }] }))
  receive(response({ result: [{ utterances: [] }] }))
  expect(events.slice(1)).toEqual([
    { type: 'partial', text: '对' },
    { type: 'partial', text: '' },
  ])
  stream.abort()
})

it.each([
  ['provider', Buffer.from('11f010000000000100000003626164', 'hex')],
  ['provider', response({ code: 45000001, message: config.apiKey })],
  ['provider', response({ code: 45000001, result: null })],
  ['protocol', Buffer.from('119110000000', 'hex')],
  ['protocol', Buffer.from('11901200000000027b7d', 'hex')],
  ['protocol', Buffer.from('11901100000000027b7d', 'hex')],
  [
    'protocol',
    response({ result: { utterances: [{ definite: true, text: '缺时间' }] } }),
  ],
  ['protocol', last],
] as const)('中断并隐藏厂商错误 #%# %s', async (code, frame) => {
  const { stream, receive, events, socket } = setup()
  receive(frame)
  socket.emit('close')
  await stream.finish()
  expect(events).toEqual([{ type: 'error', code }])
})

it('限制 gzip 解压后的帧大小', () => {
  const { stream, receive, events } = setup()
  const data = gzipSync(JSON.stringify({ message: 'a'.repeat(1024 * 1024) }))
  const header = Buffer.from('1190110000000000', 'hex')
  header.writeUInt32BE(data.length, 4)
  receive(Buffer.concat([header, data]))
  expect(events).toEqual([{ type: 'error', code: 'protocol' }])
  stream.abort()
})

it('收尾期间取消时静默释放，忽略迟到的末包', async () => {
  const { stream, controller, receive, events, socket } = setup()
  receive(ack)
  const pending = stream.finish()
  controller.abort()
  receive(last)
  await pending
  expect(events).toEqual([{ type: 'ready' }])
  expect(socket.terminate).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it('选择百炼时由百炼响应启动流', () => {
  const { stream, events, socket } = setup({
    provider: 'bailian',
    auth: 'Bearer',
    apiKey: 'synthetic-key',
    workspaceId: 'example',
    endpoint: 'wss://example.cn-beijing.maas.aliyuncs.com/api-ws/v1/inference',
    model: 'fun-asr-realtime',
  })
  const { task_id } = JSON.parse(socket.send.mock.calls[0]![0]).header
  socket.emit(
    'message',
    Buffer.from(
      JSON.stringify({
        header: { task_id, event: 'task-started' },
        payload: {},
      }),
    ),
    false,
  )
  expect(events).toEqual([{ type: 'ready' }])
  stream.abort()
})
