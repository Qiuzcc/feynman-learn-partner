import { createRecordingDiagnostics } from './recording-diagnostics'
import { afterEach, expect, it, vi } from 'vitest'
import { testScope } from '@/test/scope'
import { connectStream } from './stream'

class Socket {
  static readonly OPEN = 1
  static last: Socket
  readyState = Socket.OPEN
  bufferedAmount = 0
  protocol = ''
  constructor(
    readonly url: string,
    readonly protocols?: string[],
  ) {
    Socket.last = this
  }
  send = vi.fn()
  close = vi.fn()
  onopen?: () => void
  onclose?: () => void
  onmessage?: (message: { data: string }) => void
  event(value: unknown) {
    this.onmessage?.({ data: JSON.stringify(value) })
  }
}
const session = {
  id: 's',
  revision: 6,
  documentId: 'd',
  title: '笔记',
  markdown: '',
  contentVersion: '1',
  mode: 'closed',
  transcriptVersion: 3,
  streamState: 'segment',
  segments: [],
  reports: [],
  status: 'draft',
  finalReportId: null,
  finishedAt: null,
  memoryStatus: null,
}
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
function setup(origin = 'https://test.invalid') {
  vi.stubGlobal('WebSocket', Socket)
  const controller = new AbortController()
  const onInvalid = vi.fn()
  const onEvent = vi.fn()
  const ready = connectStream(
    { ...testScope, origin, signal: controller.signal, onInvalid },
    { id: 's', revision: 4 },
    'resume',
    onEvent,
  )
  const socket = Socket.last
  socket.onopen?.()
  return { ready, socket, onInvalid, onEvent, controller }
}
it('按 Scope 握手并等 ready 才交付发送器，封段等待尾句和 stopped', async () => {
  const { ready, socket, onEvent } = setup()
  expect(String(socket.url)).toBe('wss://test.invalid/retellings/s/stream')
  expect(JSON.parse(socket.send.mock.calls[0][0])).toEqual({
    type: 'start',
    expectedUserId: 'test',
    revision: 4,
    action: 'resume',
  })
  const frame = new ArrayBuffer(6)
  const connection = ready.then(stream => {
    stream.send(frame)
    return stream
  })
  await Promise.resolve()
  expect(socket.send).toHaveBeenCalledTimes(1)
  socket.event({ type: 'ready', epoch: 3 })
  const stream = await connection
  expect(socket.send).toHaveBeenLastCalledWith(frame)
  const stopped = stream.stop('segment')
  expect(JSON.parse(socket.send.mock.lastCall![0])).toEqual({
    type: 'stop',
    reason: 'segment',
  })
  const confirmed = {
    type: 'confirmed',
    segment: { id: 'p', text: '尾句', durationMs: 1000 },
    revision: 5,
    transcriptVersion: 3,
  }
  socket.event(confirmed)
  expect(onEvent).toHaveBeenCalledWith(confirmed)
  socket.event({ type: 'stopped', session })
  expect(await stopped).toEqual(session)
  socket.onclose?.()
  expect(onEvent).not.toHaveBeenCalledWith(
    expect.objectContaining({ type: 'error' }),
  )
})
it('在握手或封段期间取消和超时都会释放连接并拒绝等待者', async () => {
  vi.useFakeTimers()
  const early = setup('http://localhost:3000')
  expect(String(early.socket.url)).toMatch(/^ws:\/\/localhost/)
  early.controller.abort()
  await expect(early.ready).rejects.toBeDefined()
  expect(early.socket.close).toHaveBeenCalled()
  const late = setup()
  late.socket.event({ type: 'ready', epoch: 1 })
  const result = (await late.ready).stop('pause')
  vi.advanceTimersByTime(60_000)
  await expect(result).rejects.toBeDefined()
  expect(late.socket.close).toHaveBeenCalled()
})
it('身份失效通知工作区且忽略迟到的事件', async () => {
  const { ready, socket, onInvalid, onEvent } = setup()
  socket.event({ type: 'error', code: 'identity_changed' })
  await expect(ready).rejects.toBeDefined()
  expect(onInvalid).toHaveBeenCalledOnce()
  socket.event({ type: 'partial', text: '旧' })
  expect(onEvent).not.toHaveBeenCalledWith(
    expect.objectContaining({ type: 'partial' }),
  )
})
it('断线只报告一次', async () => {
  const { ready, socket, onEvent } = setup()
  socket.event({ type: 'ready', epoch: 1 })
  await ready
  socket.onclose?.()
  socket.onclose?.()
  expect(
    onEvent.mock.calls.filter(([event]) => event.type === 'error'),
  ).toHaveLength(1)
})

it.each(['拥塞', '关闭中'])(
  '音频发送遇到%s时立即断流，不再接受新帧',
  async reason => {
    const { ready, socket, onEvent } = setup()
    socket.event({ type: 'ready', epoch: 1 })
    const stream = await ready
    socket.bufferedAmount = 63000
    const frame = new ArrayBuffer(1000)
    stream.send(frame)
    expect(socket.send).toHaveBeenLastCalledWith(frame)
    if (reason === '拥塞') socket.bufferedAmount++
    else socket.readyState = 2
    stream.send(frame)
    stream.send(frame)
    expect(socket.send).toHaveBeenCalledTimes(2)
    expect(socket.close).toHaveBeenCalledOnce()
    expect(onEvent).toHaveBeenCalledWith({ type: 'error', code: 'network' })
    await expect(stream.stop('pause')).rejects.toBeDefined()
  },
)
it('拒绝字段类型错误的 ready 帧', async () => {
  const { ready, socket } = setup()
  socket.event({ type: 'ready', epoch: '3' })
  await expect(ready).rejects.toThrow('protocol')
  expect(socket.close).toHaveBeenCalled()
})

it('重复停止共用等待结果，错误会话的终帧关闭连接', async () => {
  const { ready, socket } = setup()
  socket.event({ type: 'ready', epoch: 3 })
  const stream = await ready
  const stopped = stream.stop('pause')
  expect(stream.stop('pause')).toBe(stopped)
  socket.event({ type: 'stopped', session: { ...session, id: 'other' } })
  await expect(stopped).rejects.toThrow('protocol')
  expect(socket.close).toHaveBeenCalledOnce()
})

it('服务端到限可主动封存，迟到帧不会重启发送', async () => {
  const { ready, socket, onEvent } = setup()
  socket.event({ type: 'ready', epoch: 2 })
  const stream = await ready
  const stopped = { type: 'stopped', reason: 'public_quota_exhausted', session }
  socket.event(stopped)
  expect(onEvent).toHaveBeenLastCalledWith(stopped)
  stream.send(new ArrayBuffer(2))
  expect(socket.send).toHaveBeenCalledTimes(1)
  expect(socket.close).toHaveBeenCalledOnce()
})
it('协商失败仅在 start 前回退一次，忽略旧连接事件', async () => {
  vi.stubGlobal('WebSocket', Socket)
  const ready = connectStream(
    testScope,
    session,
    'new',
    vi.fn(),
    createRecordingDiagnostics(
      {
        active: () => true,
        bind: vi.fn(),
        permission: vi.fn(),
        finish: vi.fn(),
      },
      Date.now,
    ),
  )
  const first = Socket.last
  first.onclose?.()
  const fallback = Socket.last
  expect(first).not.toBe(fallback)
  first.onopen?.()
  expect(first.send).not.toHaveBeenCalled()
  fallback.onopen?.()
  fallback.event({ type: 'ready', epoch: 1 })
  const stream = await ready
  expect(fallback.send).toHaveBeenCalledTimes(1)
  stream.abort()
})

it('v2 绑定操作号并在 stop 快照带上已发送帧和已收到的字幕，尾句单独统计', async () => {
  vi.stubGlobal('WebSocket', Socket)
  const trace = {
    active: () => true,
    bind: vi.fn(),
    permission: vi.fn(),
    finish: vi.fn(),
  }
  const diag = createRecordingDiagnostics(trace, Date.now)
  const ready = connectStream(testScope, session, 'new', vi.fn(), diag)
  const socket = Socket.last
  expect(socket.protocols).toEqual(['flp.retelling.v1', 'flp.retelling.v2'])
  socket.protocol = 'flp.retelling.v2'
  socket.onopen?.()
  const operationId = crypto.randomUUID()
  socket.event({ type: 'ready', epoch: 1, operationId })
  const s = await ready
  expect(trace.bind).toHaveBeenCalledWith(operationId)
  s.send(new ArrayBuffer(640))
  socket.event({ type: 'partial', text: 'PRIVATE_TEST_SENTINEL' })
  const stopped = s.stop('pause')
  const stop = JSON.parse(socket.send.mock.calls[2][0])
  expect(stop.diagnostics).toMatchObject({
    sentBytes: 640,
    sentFrames: 1,
    receivedPartial: 1,
    receivedFinal: 0,
  })
  expect(JSON.stringify(stop)).not.toContain('PRIVATE_TEST_SENTINEL')
  socket.event({
    type: 'confirmed',
    segment: { id: 'n', text: 'tail', durationMs: 20 },
    revision: 1,
    transcriptVersion: 1,
  })
  socket.event({ type: 'stopped', session })
  await stopped
  expect(diag.snapshot()?.receivedFinal).toBe(1)
})
it('坏操作号不能中断有效 ready', async () => {
  vi.stubGlobal('WebSocket', Socket)
  const trace = {
    active: () => true,
    bind: vi.fn(),
    permission: vi.fn(),
    finish: vi.fn(),
  }
  const ready = connectStream(
    testScope,
    session,
    'new',
    vi.fn(),
    createRecordingDiagnostics(trace, Date.now),
  )
  const socket = Socket.last
  socket.protocol = 'flp.retelling.v2'
  socket.onopen?.()
  socket.event({ type: 'ready', epoch: 1, operationId: 'invalid' })
  const stream = await ready
  expect(trace.bind).not.toHaveBeenCalled()
  stream.abort()
})
