import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'
import { inArray } from 'drizzle-orm'
import { user } from '../db/schema'
import { prepareBackendDatabase, registerClient } from './fixture'
import { startBackend } from './server'
import { startProviders } from './providers'

const encryptionKey = randomBytes(32).toString('base64')

test('迟到的连接结果不覆盖新设置', async () => {
  const pools = await prepareBackendDatabase()
  const providers = await startProviders()
  const url = 'http://127.0.0.1:4198'
  const server = await startBackend({ pools, baseURL: url, origins: [url], secret: 'backend-test-secret-at-least-32-characters', encryptionKey, registrationOpen: true, webSearchTester: async () => {} })
  const suffix = randomUUID()
  const clients = [await registerClient(url, `${suffix}-a`), await registerClient(url, `${suffix}-b`)]
  const request = async (client: typeof clients[number], method: string, path: string, version: string, body?: unknown) => fetch(`${url}${path}`, { method, headers: { cookie: client.cookie, origin: url, 'content-type': 'application/json', 'if-match': `"${version}"` }, body: body === undefined ? null : JSON.stringify(body) })
  try {
    const get = async (client: typeof clients[number]) => (await fetch(`${url}/settings`, { headers: { cookie: client.cookie } })).json()
    const before = await get(clients[0]!)
    const created = await request(clients[0]!, 'POST', '/settings/models', '0', { providerId: 'local', providerName: 'Local', baseUrl: providers.url, apiKey: 'synthetic-credential-marker', models: [{ modelId: 'model-a' }] })
    assert.equal(created.status, 200, await created.text())
    const after = await get(clients[0]!)
    assert.equal(after.version, before.version + 1)
    assert.equal(after.models.length, 1)
    assert.equal(after.connections[0].apiKeyConfigured, true)
    assert.equal(JSON.stringify(after).includes('synthetic-credential-marker'), false)
    const stored = await pools.appPool.query('select encrypted_api_key from app.model_connections')
    assert.equal(JSON.stringify(stored.rows).includes('synthetic-credential-marker'), false)
    assert.equal(providers.calls[0]!.authorization, 'Bearer synthetic-credential-marker')
    assert.equal((await get(clients[1]!)).models.length, 0)
    const otherVersion = (await get(clients[1]!)).version
    assert.equal((await request(clients[0]!, 'DELETE', `/settings/models/${after.models[0].id}`, String(otherVersion))).status, 409)
    const noVersion = await fetch(`${url}/settings/conversation-defaults`, { method: 'PUT', headers: { cookie: clients[0]!.cookie, origin: url, 'content-type': 'application/json' }, body: JSON.stringify({ modelEntryId: after.models[0].id }) })
    assert.equal(noVersion.status, 400)
    assert.equal((await request(clients[0]!, 'PUT', '/settings/conversation-defaults', String(after.version), { modelEntryId: after.models[0].id })).status, 200)
    assert.equal((await request(clients[0]!, 'DELETE', `/settings/models/${after.models[0].id}`, String(after.version + 1))).status, 409)
    assert.equal((await request(clients[1]!, 'PUT', `/settings/models/${after.models[0].id}`, '0', { displayName: 'stolen' })).status, 404)
    const initial = (await get(clients[1]!)).version
    providers.setDelay(200)
    const statuses = await Promise.all([
      request(clients[1]!, 'POST', '/settings/models', String(initial), { providerId: 'local', providerName: 'Local', baseUrl: providers.url, apiKey: 'key-b', models: [{ modelId: 'model-b' }] }),
      request(clients[1]!, 'PUT', '/settings/web-search', String(initial), { apiKey: 'search-b' }),
    ])
    assert.deepEqual(statuses.map(response => response.status).sort(), [200, 409])
    const foreign = await pools.db.select().from(user).where(inArray(user.email, clients.map(client => client.email)))
    assert.equal(foreign.length, 2)
  } finally {
    await server.close()
    await providers.close()
    await pools.db.delete(user).where(inArray(user.email, clients.map(client => client.email)))
    await pools.close()
  }
})
