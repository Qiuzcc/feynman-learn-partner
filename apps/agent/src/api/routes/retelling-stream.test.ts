import { createTelemetry } from '../../observability/telemetry'
import type { Signal } from '../../observability/operation'
import { Hono } from 'hono'
import { afterEach, expect, it, vi } from 'vitest'
import { mountRetellingStream } from './retelling-stream'
import { PublicServiceError } from '../../services/guest/errors'

type Callbacks = {
  onOpen(event: unknown, ws: unknown): void
  onMessage(event: { data: string | ArrayBuffer }): void
  onClose(): void
}
let open: (context: unknown) => Promise<Callbacks>
vi.mock('@hono/node-server', () => ({
  upgradeWebSocket: (factory: typeof open) => {
    open = factory
    return () => {}
  },
}))
vi.mock('../../services/retelling/sessions', () => ({
  sessionsFor: () => ({
    get: async () => ({ status: 'draft', revision: 0 }),
    begin: async () => ({ epoch: 1 }),
    seal: async () => ({}),
  }),
}))
afterEach(() => vi.useRealTimers())

async function setup(exhausted = false) {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-22T12:00:00+08:00'))
  const received: number[] = []
  const owner = {
    userId: 'guest',
    resourceId: 'guest',
    kind: 'anonymous' as const,
  }
  const settle = vi.fn(async () => true)
  let count = 0
  const signals: Signal[] = []
  const server = mountRetellingStream(new Hono(), {
    telemetry: createTelemetry(s => signals.push(s)),
    db: {} as never,
    requireOwner: async () => owner,
    resolveSpeech: async () => ({ provider: 'bailian' }) as never,
    usage: {
      reserveSpeech: async () => {
        count++
        if (count > 1) {
          await new Promise(resolve => setTimeout(resolve, 220))
          if (exhausted)
            throw new PublicServiceError(
              'speech',
              'public_quota_exhausted',
              'user',
            )
        }
        return { day: '2026-12-22', units: 15, callId: String(count) }
      },
      markSent: async () => {},
      settle,
    } as unknown as Parameters<typeof mountRetellingStream>[1]['usage'],
    openSpeech: (_, emit) => {
      emit({ type: 'ready' })
      return {
        send: frame => received.push(frame[0]!),
        abort() {},
        finish: async () => emit({ type: 'done' }),
      }
    },
  })
  const stream = await open({
    req: { raw: { headers: new Headers() }, param: () => 'session' },
  })
  const events: string[] = []
  stream.onOpen(
    {},
    {
      readyState: 1,
      send: (s: string) => events.push(JSON.parse(s).type),
      close() {},
    },
  )
  stream.onMessage({
    data: JSON.stringify({
      type: 'start',
      action: 'new',
      revision: 0,
      expectedUserId: owner.userId,
    }),
  })
  await vi.advanceTimersByTimeAsync(0)
  expect(events).toContain('ready')
  const frame = (value: number) =>
    stream.onMessage({ data: new Uint8Array([value, 0]).buffer })
  return { signals, server, frame, events, received, settle, stream }
}
it.each([false, true])(
  '续额时按顺序保留帧，只有授权后才转发，耗尽=%s',
  async exhausted => {
    const { server, frame, events, received } = await setup(exhausted)
    try {
      frame(1)
      await vi.advanceTimersByTimeAsync(15020)
      frame(2)
      await vi.advanceTimersByTimeAsync(100)
      frame(3)
      expect(received).toEqual([1])
      await vi.advanceTimersByTimeAsync(110)
      if (exhausted) {
        expect(events).toContain('stopped')
        expect(received).toEqual([1])
      } else {
        frame(4)
        expect(received).toEqual([1, 2, 3, 4])
      }
    } finally {
      await server.close()
    }
  },
)

it('续额中暂停时先送出已获授权的尾帧再封存，重复暂停不重复结算', async () => {
  const { server, frame, received, stream, events, settle } = await setup()
  try {
    frame(1)
    await vi.advanceTimersByTimeAsync(15010)
    frame(2)
    const stop = { data: JSON.stringify({ type: 'stop', reason: 'pause' }) }
    stream.onMessage(stop)
    stream.onMessage(stop)
    await vi.advanceTimersByTimeAsync(240)
    expect(received).toEqual([1, 2])
    expect(events).toEqual(['ready', 'stopped'])
    expect(settle).toHaveBeenCalledTimes(2)
  } finally {
    await server.close()
  }
})

it('续额期间断开时不再转发缓存，也不重复封存计量', async () => {
  const { server, frame, received, stream, settle, signals } = await setup()
  frame(1)
  await vi.advanceTimersByTimeAsync(15010)
  frame(2)
  stream.onClose()
  await vi.advanceTimersByTimeAsync(230)
  await server.close()
  expect(received).toEqual([1])
  expect(settle).toHaveBeenCalledTimes(2)
  expect(
    signals.find(s => s.operation === 'retelling.stream')?.speech,
  ).toMatchObject({ receivedBytes: 4, forwardedBytes: 2, quality: 'unknown' })
})

it.each(['pause', 'disconnect', 'timeout', 'shutdown'] as const)(
  'reports %s once',
  async action => {
    const { signals, stream, server } = await setup()
    if (action === 'pause')
      stream.onMessage({
        data: JSON.stringify({ type: 'stop', reason: 'pause' }),
      })
    if (action === 'disconnect') stream.onClose()
    await vi.advanceTimersByTimeAsync(action === 'timeout' ? 46000 : 10)
    await server.close()
    const result = {
      pause: 'succeeded',
      disconnect: 'interrupted',
      timeout: 'failed',
      shutdown: 'cancelled',
    }[action]
    // This timeout is the local idle timer. No upstream error was reported.
    expect(
      signals.find(s => s.operation === 'retelling.stream')?.speech?.ready,
    ).toBe(true)
    expect(signals).toHaveLength(2)
    expect(signals).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          operation: 'retelling.stream',
          outcome: result,
          ...(action === 'timeout' && { code: 'SPEECH_TIMEOUT' }),
        }),
        expect.objectContaining({
          operation: 'speech.recognize',
          provider: 'bailian',
          outcome: action === 'timeout' ? 'interrupted' : result,
        }),
      ]),
    )
    expect(signals[0]?.operationId).toBe(signals[1]?.operationId)
  },
)
