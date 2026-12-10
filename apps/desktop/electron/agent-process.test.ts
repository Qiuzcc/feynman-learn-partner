import { EventEmitter } from 'node:events'
import { createServer, type AddressInfo, type Server } from 'node:net'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  shouldReportExit,
  stopAgent,
  waitForPort,
  type AgentChild,
} from './agent-process'

const servers: Server[] = []

function listenOnEphemeralPort(): Promise<number> {
  const server = createServer()
  servers.push(server)
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () =>
      resolve((server.address() as AddressInfo).port),
    )
  })
}

type StoppableChild = Parameters<typeof stopAgent>[0]
type FakeChild = EventEmitter & { kill: ReturnType<typeof vi.fn> }

function fakeChild(): FakeChild {
  return Object.assign(new EventEmitter(), { kill: vi.fn() })
}

afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map(
        server => new Promise<void>(resolve => server.close(() => resolve())),
      ),
  )
  vi.useRealTimers()
})

describe('waitForPort', () => {
  it('resolves once the port accepts connections', async () => {
    const port = await listenOnEphemeralPort()

    await expect(waitForPort(port, 1000)).resolves.toBeUndefined()
  })

  it('rejects when nothing listens in time', async () => {
    const port = await listenOnEphemeralPort()
    await new Promise<void>(resolve => servers.pop()?.close(() => resolve()))

    await expect(waitForPort(port, 200)).rejects.toThrow(/did not start/)
  })
})

describe('shouldReportExit', () => {
  const handle = {
    child: fakeChild(),
    stop: async () => {},
  } as unknown as AgentChild

  it('reports a crash of the current agent', () => {
    expect(shouldReportExit({ quitting: false, current: handle, handle })).toBe(
      true,
    )
  })

  it('stays quiet during app quit', () => {
    expect(shouldReportExit({ quitting: true, current: handle, handle })).toBe(
      false,
    )
  })

  it('stays quiet when the agent was stopped on purpose', () => {
    expect(shouldReportExit({ quitting: false, current: null, handle })).toBe(
      false,
    )
    const replacement = {
      child: fakeChild(),
      stop: async () => {},
    } as unknown as AgentChild
    expect(
      shouldReportExit({
        quitting: false,
        current: replacement,
        handle,
      }),
    ).toBe(false)
  })
})

describe('stopAgent', () => {
  it('sends SIGTERM and resolves when the child exits', async () => {
    const child = fakeChild()
    const stopping = stopAgent(child as unknown as StoppableChild, 3000)
    child.emit('exit')
    await expect(stopping).resolves.toBeUndefined()
    expect(child.kill).toHaveBeenCalledWith('SIGTERM')
    expect(child.kill).toHaveBeenCalledTimes(1)
  })

  it('escalates to SIGKILL after the grace period', async () => {
    vi.useFakeTimers()
    const child = fakeChild()
    const stopping = stopAgent(child as unknown as StoppableChild, 3000)
    await vi.advanceTimersByTimeAsync(3000)
    await expect(stopping).resolves.toBeUndefined()
    expect(child.kill).toHaveBeenNthCalledWith(1, 'SIGTERM')
    expect(child.kill).toHaveBeenNthCalledWith(2, 'SIGKILL')
  })
})
