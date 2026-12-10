import { createServer, type Server } from 'node:net'

import { afterEach, describe, expect, it } from 'vitest'

import { pickPort } from './port'

const servers: Server[] = []

function randomBase(): number {
  return 20000 + Math.floor(Math.random() * 20000)
}

function listen(port: number): Promise<Server> {
  const server = createServer()
  servers.push(server)
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve(server))
  })
}

afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map(
        server => new Promise<void>(resolve => server.close(() => resolve())),
      ),
  )
})

describe('pickPort', () => {
  it('skips ports that are already in use', async () => {
    const base = await pickPort(randomBase(), 100)
    await listen(base)
    const port = await pickPort(base, 5)
    expect(port).toBeGreaterThan(base)
    expect(port).toBeLessThan(base + 5)
  })

  it('rejects when the whole range is occupied', async () => {
    const base = await pickPort(randomBase(), 100)
    await listen(base)
    await listen(base + 1)
    await listen(base + 2)
    await expect(pickPort(base, 3)).rejects.toThrow(/No free port/)
  })
})
