import { once } from 'node:events'
import { connect, createServer, type Socket } from 'node:net'
import { createDatabasePools } from '../db/pools'
import { prepareIdentityDatabase } from '../db/test-postgres'

export type BackendPools = Awaited<ReturnType<typeof prepareIdentityDatabase>>

export async function prepareBackendDatabase(): Promise<BackendPools> {
  return prepareIdentityDatabase()
}

export async function registerClient(url: string, suffix = crypto.randomUUID()) {
  const email = `backend-${suffix}@test.invalid`
  const password = 'test-password-only'
  const response = await fetch(`${url}/auth/sign-up/email`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: url },
    body: JSON.stringify({ email, password, name: suffix }),
  })
  const cookie = response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ')
  if (!response.ok) throw new Error(`Registration failed: ${response.status}`)
  const userId: string = (await response.clone().json()).user.id
  return { cookie, email, response, userId, password }
}

export async function startDatabaseProxy(target: string) {
  const targetUrl = new URL(target)
  const sockets = new Set<Socket>()
  let enabled = true
  const server = createServer(client => {
    sockets.add(client)
    let upstream: Socket | undefined
    client.on('close', () => sockets.delete(client))
    client.on('error', () => upstream?.destroy())
    if (!enabled) {
      client.destroy()
      return
    }
    upstream = connect(Number(targetUrl.port), targetUrl.hostname)
    sockets.add(upstream)
    upstream.on('close', () => sockets.delete(upstream!))
    upstream.on('error', () => client.destroy())
    client.pipe(upstream)
    upstream.pipe(client)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Database proxy address unavailable')
  const url = new URL(target)
  url.hostname = '127.0.0.1'
  url.port = String(address.port)
  return {
    url: url.href,
    setEnabled(value: boolean) {
      enabled = value
      if (!value) for (const socket of sockets) socket.destroy()
    },
    close: () => new Promise<void>((resolve, reject) => {
      for (const socket of sockets) socket.destroy()
      server.close(error => error ? reject(error) : resolve())
    }),
  }
}
