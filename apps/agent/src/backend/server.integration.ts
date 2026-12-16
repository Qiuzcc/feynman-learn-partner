import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID, randomBytes } from 'node:crypto'
import { user } from '../db/schema'
import { inArray } from 'drizzle-orm'
import { prepareBackendDatabase, registerClient } from './fixture'
import { startBackend, createBackendApp } from './server'

test('服务缺少有效凭据主密钥时拒绝启动', async () => {
  const pools = await prepareBackendDatabase()
  try {
    for (const encryptionKey of ['', 'invalid!', randomBytes(16).toString('base64')]) {
      assert.throws(() => createBackendApp({ pools, baseURL: 'http://127.0.0.1:4198', origins: [], secret: 'backend-test-secret-at-least-32-characters', encryptionKey }))
    }
  } finally { await pools.close() }
})

test('两端真实登录且只能访问白名单', async () => {
  const pools = await prepareBackendDatabase()
  const url = 'http://127.0.0.1:4198'
  const server = await startBackend({ pools, baseURL: url, origins: [url], secret: 'backend-test-secret-at-least-32-characters', encryptionKey: randomBytes(32).toString('base64'), registrationOpen: true })
  const suffix = randomUUID()
  const clients = [await registerClient(url, `${suffix}-web`), await registerClient(url, `${suffix}-desktop`)]
  try {
    const statuses = []
    for (const client of clients) statuses.push((await fetch(`${url}/identity`, { headers: { cookie: client.cookie } })).status)
    const anonymous = (await fetch(`${url}/identity`)).status
    const unknown = (await fetch(`${url}/api/agents`, { headers: { cookie: clients[0]!.cookie } })).status
    const studio = (await fetch(`${url}/studio`, { headers: { cookie: clients[0]!.cookie } })).status
    const preflight = await fetch(`${url}/auth/sign-in/email`, { method: 'OPTIONS', headers: { origin: url, 'access-control-request-method': 'POST' } })
    const revoked = await fetch(`${url}/auth/sign-out`, { method: 'POST', headers: { cookie: clients[1]!.cookie, origin: url } })
    const afterRevoke = (await fetch(`${url}/identity`, { headers: { cookie: clients[1]!.cookie } })).status
    assert.deepEqual([...statuses, anonymous, unknown, studio, preflight.status, afterRevoke, revoked.status], [200, 200, 401, 404, 404, 204, 401, 200])
    assert.equal(preflight.headers.get('access-control-allow-origin'), url)
    const badOrigin = await fetch(`${url}/identity`, { headers: { cookie: clients[0]!.cookie, origin: 'https://untrusted.invalid' } })
    assert.equal(badOrigin.status, 403)
    const mastra = await pools.appPool.query("select count(*)::int as count from information_schema.tables where table_schema='mastra'")
    assert.ok(mastra.rows[0].count > 0)
  } finally {
    await server.close()
    await pools.db.delete(user).where(inArray(user.email, clients.map(client => client.email)))
    await pools.close()
  }
})

test('业务存储故障时不返回身份', async () => {
  const pools = await prepareBackendDatabase()
  const url = 'http://127.0.0.1:4198'
  const server = await startBackend({ pools, baseURL: url, origins: [url], secret: 'backend-test-secret-at-least-32-characters', encryptionKey: randomBytes(32).toString('base64'), registrationOpen: true })
  const client = await registerClient(url)
  await pools.appPool.end()
  try {
    const response = await fetch(`${url}/identity`, { headers: { cookie: client.cookie } })
    assert.equal(response.status, 503)
  } finally {
    await server.close()
    const cleanup = await prepareBackendDatabase()
    await cleanup.db.delete(user).where(inArray(user.email, [client.email]))
    await cleanup.close()
  }
})
