import { EventEmitter } from 'node:events'
import { createServer, type Server } from 'node:net'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { stopAgent, waitForPort } from './agent-process'
import { pickPort } from './port'

const servers: Server[] = []

type StoppableChild = Parameters<typeof stopAgent>[0]
type FakeChild = EventEmitter & { kill: ReturnType<typeof vi.fn> }

function fakeChild(): FakeChild {
  return Object.assign(new EventEmitter(), { kill: vi.fn() })
}

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      server => new Promise<void>(resolve => server.close(() => resolve())),
    ),
  )
  vi.useRealTimers()
})

describe('waitForPort', () => {
  it('resolves once the port accepts connections', async () => {
    const port = await pickPort(14111, 100)
    const server = createServer()
    servers.push(server)
    await new Promise<void>(resolve =>
      server.listen(port, '127.0.0.1', () => resolve()),
    )

    await expect(waitForPort(port, 1000)).resolves.toBeUndefined()
  })

  it('rejects when nothing listens in time', async () => {
    const port = await pickPort(14111, 100)
    await expect(waitForPort(port, 200)).rejects.toThrow(/did not start/)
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
