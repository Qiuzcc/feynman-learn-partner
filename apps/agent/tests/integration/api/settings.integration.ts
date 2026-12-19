import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'
import { inArray } from 'drizzle-orm'
import { user } from '../../../src/db/schema'
import { prepareBackendDatabase, registerClient } from '../../helpers/backend'
import { startBackend } from '../../../src/api/server'
import { startProviders } from '../../helpers/providers'

const encryptionKey = randomBytes(32).toString('base64')

test('迟到的连接结果不覆盖新设置', async () => {
  const pools = await prepareBackendDatabase()
  const providers = await startProviders()
  const url = 'http://127.0.0.1:4298'
  const server = await startBackend({
    pools,
    baseURL: url,
    origins: [url],
    secret: 'backend-test-secret-at-least-32-characters',
    encryptionKey,
    registrationOpen: true,
    webSearchTester: async () => {},
  })
  const suffix = randomUUID()
  const clients = [
    await registerClient(url, `${suffix}-a`),
    await registerClient(url, `${suffix}-b`),
  ]
  const request = async (
    client: (typeof clients)[number],
    method: string,
    path: string,
    version: string,
    body?: unknown,
  ) =>
    fetch(`${url}${path}`, {
      method,
      headers: {
        cookie: client.cookie,
        'X-Expected-User-Id': client.userId,
        origin: url,
        'content-type': 'application/json',
        'if-match': `"${version}"`,
      },
      body: body === undefined ? null : JSON.stringify(body),
    })
  try {
    const get = async (client: (typeof clients)[number]) =>
      (
        await fetch(`${url}/settings`, {
          headers: {
            cookie: client.cookie,
            'X-Expected-User-Id': client.userId,
          },
        })
      ).json()
    const before = await get(clients[0]!)
    assert.deepEqual(before.workflowModels, { mode: 'follow' })
    const created = await request(
      clients[0]!,
      'POST',
      '/settings/models',
      '0',
      {
        providerId: 'local',
        providerName: 'Local',
        baseUrl: providers.url,
        apiKey: 'synthetic-credential-marker',
        models: [{ modelId: 'model-a' }],
      },
    )
    assert.equal(created.status, 200, await created.text())
    const after = await get(clients[0]!)
    assert.equal(after.version, before.version + 1)
    assert.equal(after.models.length, 1)
    assert.equal(after.conversationDefaults.modelEntryId, after.models[0].id)
    assert.equal(after.conversationDefaults.contextUsageLimit, null)
    assert.equal(after.connections[0].apiKeyConfigured, true)
    assert.equal(
      JSON.stringify(after).includes('synthetic-credential-marker'),
      false,
    )
    const stored = await pools.appPool.query(
      'select encrypted_api_key from app.model_connections',
    )
    assert.equal(
      JSON.stringify(stored.rows).includes('synthetic-credential-marker'),
      false,
    )
    assert.equal(
      providers.calls[0]!.authorization,
      'Bearer synthetic-credential-marker',
    )
    assert.equal((await get(clients[1]!)).models.length, 0)
    const otherVersion = (await get(clients[1]!)).version
    assert.equal(
      (
        await request(
          clients[0]!,
          'DELETE',
          `/settings/models/${after.models[0].id}`,
          String(otherVersion),
        )
      ).status,
      409,
    )
    const noVersion = await fetch(`${url}/settings/conversation-defaults`, {
      method: 'PUT',
      headers: {
        cookie: clients[0]!.cookie,
        'X-Expected-User-Id': clients[0]!.userId,
        origin: url,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ modelEntryId: after.models[0].id }),
    })
    assert.equal(noVersion.status, 400)
    assert.equal(
      (
        await request(
          clients[0]!,
          'PUT',
          '/settings/conversation-defaults',
          String(after.version),
          { modelEntryId: after.models[0].id },
        )
      ).status,
      200,
    )
    assert.equal(
      (
        await request(
          clients[0]!,
          'DELETE',
          `/settings/models/${after.models[0].id}`,
          String(after.version + 1),
        )
      ).status,
      409,
    )
    assert.equal(
      (
        await request(
          clients[1]!,
          'PUT',
          `/settings/models/${after.models[0].id}`,
          '0',
          { displayName: 'stolen' },
        )
      ).status,
      404,
    )
    const path = '/settings/workflow-models'
    const follow = { mode: 'follow' }
    const stage = { modelEntryId: after.models[0].id }
    const custom = { mode: 'custom', outline: stage, document: stage }
    const version = String(after.version + 1)
    await assertStatus(
      await request(clients[1]!, 'PUT', path, String(otherVersion), custom),
      404,
    )
    await assertStatus(
      await request(clients[0]!, 'PUT', path, version, {
        mode: 'custom',
        outline: stage,
      }),
      400,
    )
    await assertStatus(
      await request(clients[0]!, 'PUT', path, version, {
        ...custom,
        document: { ...stage, reasoningLevel: 'max' },
      }),
      400,
    )
    await assertStatus(
      await request(clients[0]!, 'PUT', path, version, custom),
      200,
    )
    assert.deepEqual((await get(clients[0]!)).workflowModels, custom)
    await assertStatus(
      await request(
        clients[0]!,
        'PUT',
        '/settings/models/' + stage.modelEntryId,
        String(after.version + 2),
        { reasoningLevels: ['high'] },
      ),
      400,
    )
    await assertStatus(
      await request(clients[0]!, 'PUT', path, version, follow),
      409,
    )
    const reset = await request(
      clients[0]!,
      'PUT',
      path,
      String(after.version + 2),
      follow,
    )
    await assertStatus(reset, 200)
    assert.deepEqual((await reset.json()).workflowModels, follow)
    const initial = (await get(clients[1]!)).version
    providers.setDelay(200)
    const statuses = await Promise.all([
      request(clients[1]!, 'POST', '/settings/models', String(initial), {
        providerId: 'local',
        providerName: 'Local',
        baseUrl: providers.url,
        apiKey: 'key-b',
        models: [{ modelId: 'model-b' }],
      }),
      request(clients[1]!, 'PUT', '/settings/web-search', String(initial), {
        apiKey: 'search-b',
      }),
    ])
    assert.deepEqual(
      statuses.map(response => response.status).sort(),
      [200, 409],
    )
    const foreign = await pools.db
      .select()
      .from(user)
      .where(
        inArray(
          user.email,
          clients.map(client => client.email),
        ),
      )
    assert.equal(foreign.length, 2)
  } finally {
    await server.close()
    await providers.close()
    await pools.db.delete(user).where(
      inArray(
        user.email,
        clients.map(client => client.email),
      ),
    )
    await pools.close()
  }
})

test('空密钥沿用只测试本次模型，轮换密钥才测试同连接旧模型', async () => {
  const pools = await prepareBackendDatabase()
  const url = 'http://127.0.0.1:4298'
  let failOld = false
  let calls = 0
  const server = await startBackend({
    pools,
    baseURL: url,
    origins: [url],
    secret: 'backend-test-secret-at-least-32-characters',
    encryptionKey,
    registrationOpen: true,
    modelTester: async input => {
      calls++
      return input.models.map(({ modelId }) =>
        failOld && modelId === 'old-model'
          ? { modelId, success: false, error: 'Rejected ' + input.apiKey }
          : { modelId, success: true },
      )
    },
    webSearchTester: async () => {},
  })
  const client = await registerClient(url, randomUUID())
  const get = async () =>
    (
      await fetch(`${url}/settings`, {
        headers: { cookie: client.cookie, 'X-Expected-User-Id': client.userId },
      })
    ).json()
  const mutate = async (method: string, path: string, body: unknown) => {
    const current = await get()
    return fetch(`${url}${path}`, {
      method,
      headers: {
        cookie: client.cookie,
        'X-Expected-User-Id': client.userId,
        origin: url,
        'content-type': 'application/json',
        'if-match': `"${current.version}"`,
      },
      body: JSON.stringify(body),
    })
  }
  try {
    const path = '/settings/models'
    const base = {
      providerId: 'custom',
      providerName: 'Local',
      baseUrl: 'http://127.0.0.1:1/v1',
    }
    const first = await mutate('POST', path, {
      ...base,
      apiKey: 'key',
      models: [{ modelId: 'old-model' }],
    })
    await assertStatus(first, 200)
    const created = await first.json()
    const firstId = created.models[0].id
    assert.equal(created.conversationDefaults.modelEntryId, firstId)
    const modelPath = path + '/' + firstId
    const before = calls
    const invalid = { reasoningLevels: ['max'] }
    const create = await mutate('POST', path, {
      ...base,
      models: [{ modelId: 'invalid', ...invalid }],
    })
    const update = await mutate('PUT', modelPath, invalid)
    assert.deepEqual(
      [create.status, update.status, calls - before],
      [400, 400, 0],
    )
    failOld = true
    await assertStatus(
      await mutate('POST', path, {
        ...base,
        models: [{ modelId: 'new-model' }],
      }),
      200,
    )
    const secondId = (await get()).models.find(
      (m: { id: string }) => m.id !== firstId,
    ).id
    await assertStatus(
      await mutate('PUT', '/settings/workflow-models', {
        mode: 'custom',
        outline: { modelEntryId: firstId },
        document: { modelEntryId: secondId },
      }),
      200,
    )
    await assertStatus(
      await mutate('DELETE', path + '/' + secondId, undefined),
      409,
    )
    const saved = await get()
    assert.equal(saved.conversationDefaults.modelEntryId, firstId)
    for (const method of ['POST', 'PUT']) {
      const extra =
        method === 'POST'
          ? { ...base, models: [{ modelId: 'another-model' }] }
          : {}
      const response = await mutate(
        method,
        method === 'POST' ? path : modelPath,
        { ...extra, apiKey: 'rotated' },
      )
      await assertStatus(response, 502)
      const payload = await response.json()
      assert.ok(!JSON.stringify(payload).includes('rotated'))
      const error = 'Rejected [redacted]'
      assert.equal(payload.error, error)
      assert.deepEqual(
        new Set(payload.results),
        new Set([
          { modelId: 'old-model', success: false, error },
          { modelId: 'new-model', success: true },
          ...(method === 'POST'
            ? [{ modelId: 'another-model', success: true }]
            : []),
        ]),
      )
      assert.deepEqual(await get(), saved)
    }
  } finally {
    await server.close()
    await pools.db.delete(user).where(inArray(user.email, [client.email]))
    await pools.close()
  }
})

async function assertStatus(response: Response, expected: number) {
  if (response.status !== expected) assert.fail(await response.text())
  assert.equal(response.status, expected)
}
