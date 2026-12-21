import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { prepareBackendDatabase } from '../../helpers/backend'
import { user } from '../../../src/db/schema'
import { createCredentials } from '../../../src/services/settings/credentials'
import { SettingsStore } from '../../../src/services/settings/settings'
import { readSearchSettings } from '../../../src/services/settings/search-settings'
test('按目录顺序保存通过项，失败、重复、取消和冲突没有额外写入', async () => {
  const pools = await prepareBackendDatabase(),
    db = pools.db,
    userId = randomUUID()
  const credentials = createCredentials(randomBytes(32).toString('base64'))
  const store = new SettingsStore(
    { userId },
    {
      db,
      credentials,
      modelTester: async ({ models }) =>
        models.map(({ modelId }) =>
          modelId === 'qwen3.7-plus'
            ? { modelId, success: false, error: 'fake-secret' }
            : { modelId, success: true },
        ),
      fetchImpl: async (url, init) =>
        Response.json(
          String(url).includes('WebFetch')
            ? { success: false }
            : {
                success: true,
                data: init?.body
                  ? { content: [{ text: '[test](https://example.com)' }] }
                  : [
                      {
                        name: 'search',
                        inputSchema: { properties: { query: {} } },
                      },
                    ],
              },
        ),
    },
  )
  const input = {
    provider: 'bailian' as const,
    modelIds: ['qwen4-max', 'qwen3.8-flash', 'qwen3.7-plus'],
    speech: false,
    webSearch: true,
    credentials: { shared: { apiKey: 'fake-secret', workspaceId: 'ws' } },
  }
  const signal = new AbortController().signal
  try {
    await db.insert(user).values({
      id: userId,
      email: userId + '@test.invalid',
      name: 'test',
      emailVerified: true,
    })
    const failed = await store.connectServices(
      0,
      { ...input, modelIds: ['qwen3.7-plus'] },
      signal,
    )
    assert.equal(failed.settings.version, 0)
    await assert.rejects(store.connectServices(0, input, AbortSignal.abort()))
    const both = await Promise.allSettled([
      store.connectServices(0, input, signal),
      store.connectServices(0, input, signal),
    ])
    const success = both.find(x => x.status === 'fulfilled')!.value
    assert.equal(both.find(x => x.status === 'rejected')!.reason.status, 409)
    assert.equal(success.settings.version, 1)
    assert.equal(success.settings.models.length, 2)
    assert.equal(
      success.settings.models.find(m => m.modelId === 'qwen3.8-flash')?.id,
      success.settings.conversationDefaults.modelEntryId,
    )
    assert.equal((await readSearchSettings(db, userId)).active, null)
    assert(!JSON.stringify(success).includes('fake-secret'))
    assert.equal(
      success.results.find(r => r.service === 'webSearch')?.steps?.fetch.ok,
      false,
    )
    const repeated = await store.connectServices(
      1,
      { ...input, modelIds: input.modelIds.slice(0, 2), webSearch: false },
      signal,
    )
    assert(repeated.results.every(r => r.status === 'skipped'))
    assert.equal(repeated.settings.version, 1)
  } finally {
    await db.delete(user).where(eq(user.id, userId))
    await pools.close()
  }
})

import { startBackend } from '../../../src/api/server'
import { registerClient } from '../../helpers/backend'
test('版本化接入接口不回显凭据，区分 400、409、422 和部分成功', async () => {
  const pools = await prepareBackendDatabase()
  const url = 'http://127.0.0.1:4294'
  const server = await startBackend({
    pools,
    baseURL: url,
    origins: [url],
    secret: 'backend-test-secret-at-least-32-characters',
    encryptionKey: randomBytes(32).toString('base64'),
    registrationOpen: true,
    modelTester: async ({ models }) =>
      models.map(({ modelId }) =>
        modelId === 'qwen4-max'
          ? { modelId, success: true }
          : { modelId, success: false, error: 'fake-sensitive-value' },
      ),
  })
  const { userId, cookie } = await registerClient(url)
  const input = {
    provider: 'bailian',
    modelIds: ['qwen3.7-plus'],
    speech: false,
    webSearch: false,
    credentials: {
      shared: { apiKey: 'fake-sensitive-value', workspaceId: 'ws' },
    },
  }
  const send = (body: unknown, version?: number, method = 'POST') =>
    fetch(url + '/settings/ai-services', {
      method,
      headers: {
        origin: url,
        cookie,
        'X-Expected-User-Id': userId,
        'content-type': 'application/json',
        ...(version === undefined ? {} : { 'If-Match': '"' + version + '"' }),
      },
      body: JSON.stringify(body),
    })
  try {
    assert.equal((await send(input)).status, 400)
    assert.equal((await send({ ...input, baseUrl: url }, 0)).status, 400)
    assert.equal((await send(input, 0)).status, 422)
    const response = await send(
      { ...input, modelIds: [...input.modelIds, 'qwen4-max'] },
      0,
    )
    assert.equal(response.status, 200)
    const result = await response.json()
    assert.equal(result.settings.version, 1)
    assert.equal(result.settings.speechSettings.version, 1)
    assert.equal(result.settings.webSearch.apiKeyConfigured, false)
    assert.equal(result.settings.reusableConnections.length, 1)
    assert(
      !/fake-sensitive-value|encryptedApiKey|nonce/.test(
        JSON.stringify(result),
      ),
    )
    assert.equal((await send(input, 0)).status, 409)
    assert.equal(
      (
        await send(
          {
            service: 'models',
            action: 'retest',
            connectionId: result.settings.connections[0].id,
          },
          1,
          'PUT',
        )
      ).status,
      200,
    )
  } finally {
    await server.close()
    await pools.db.delete(user).where(eq(user.id, userId))
    await pools.close()
  }
})
import { createBailianFixture } from '../../helpers/providers'
import { createWebFetchTool } from '../../../src/mastra/tools/web-fetch'
import { createWebSearchTool } from '../../../src/mastra/tools/web-search'
import { createSpeechResolver } from '../../../src/services/settings/speech'
test('新用户百炼共享密钥可直接搜索、使用模型工具和语音，无 DeepSeek 请求', async () => {
  const fixture = createBailianFixture()
  const pools = await prepareBackendDatabase(),
    userId = randomUUID(),
    db = pools.db
  const credentials = createCredentials(randomBytes(32).toString('base64'))
  const owner = { userId, resourceId: userId }
  const store = new SettingsStore(owner, {
    db,
    credentials,
    fetchImpl: fixture.fetchImpl,
    openSpeech(config, emit) {
      assert.equal(config.provider, 'bailian')
      emit({ type: 'ready' })
      return { send() {}, async finish() {}, abort() {} }
    },
  })
  try {
    await db.insert(user).values({
      id: userId,
      email: userId + '@test.invalid',
      name: 'test',
      emailVerified: true,
    })
    const { settings } = await store.connectServices(
      0,
      {
        provider: 'bailian',
        speech: true,
        webSearch: true,
        modelIds: ['qwen3.7-plus'],
        credentials: { shared: { apiKey: 'synthetic', workspaceId: 'test' } },
      },
      new AbortController().signal,
    )
    assert.equal(settings.speechSettings.active, 'bailian')
    assert.equal(settings.searchSettings.active, 'bailian')
    assert.equal(settings.webSearch.apiKeyConfigured, false)
    assert.equal(settings.reusableConnections.length, 1)
    assert.equal(settings.reusableConnections[0]?.services.length, 3)
    assert.equal(
      (await createSpeechResolver({ db, credentials })(owner)).apiKey,
      'synthetic',
    )
    const getClient = () => store.searchClient(fixture.fetchImpl)
    assert.equal(
      (await (await getClient())!.search({ query: 'test' })).results[0]?.title,
      'Example',
    )
    const results = await createWebSearchTool({ getClient }).execute?.({
      query: 'example',
    })
    assert.match(JSON.stringify(results), /Example/)
    assert.match(
      JSON.stringify(
        await createWebFetchTool({ getClient }).execute?.({
          url: 'https://example.com',
        }),
      ),
      /example body/,
    )
    assert(
      fixture.calls.every(
        call => call.host === 'test.cn-beijing.maas.aliyuncs.com',
      ),
    )
  } finally {
    await db.delete(user).where(eq(user.id, userId))
    await pools.close()
  }
})

test('火山三类密钥独立，追加百炼搜索不改选，切换失败保留原选择', async () => {
  const pools = await prepareBackendDatabase(),
    userId = randomUUID(),
    db = pools.db
  const credentials = createCredentials(randomBytes(32).toString('base64'))
  const ali = createBailianFixture()
  const requests = new Map<string, Set<string>>()
  let denied = true
  const store = new SettingsStore(
    { userId },
    {
      db,
      credentials,
      fetchImpl: async (input, init) => {
        const url = new URL(String(input))
        if (url.hostname.endsWith('.maas.aliyuncs.com'))
          return ali.fetchImpl(input, init)
        const key = new Headers(init?.headers).get('authorization')!
        const hosts = requests.get(key) ?? new Set()
        hosts.add(url.hostname)
        requests.set(key, hosts)
        if (url.hostname === 'ark.cn-beijing.volces.com') {
          assert.equal(url.pathname, '/api/v3/chat/completions')
          return Response.json({ choices: [{ message: { content: 'ok' } }] })
        }
        if (url.pathname.endsWith('/fetch'))
          return denied
            ? new Response(null, { status: 403 })
            : Response.json({
                Result: { Data: { ContentText: 'text', StatusCode: 200 } },
              })
        return Response.json({
          Result: {
            WebResults: [{ Url: 'https://example.org', Title: 'Source' }],
          },
        })
      },
      openSpeech(config, emit) {
        assert.equal(config.apiKey, 'voice-only')
        assert.equal(config.provider, 'volcengine')
        emit({ type: 'ready' })
        return { send() {}, async finish() {}, abort() {} }
      },
    },
  )
  const signal = new AbortController().signal
  try {
    await db
      .insert(user)
      .values({
        id: userId,
        email: userId + '@test.invalid',
        name: 'test',
        emailVerified: true,
      })
    const input = {
      provider: 'volcengine' as const,
      modelIds: ['doubao-seed-2-2-turbo-261215'],
      speech: true,
      webSearch: true,
      credentials: {
        models: { apiKey: 'ark-only' },
        speech: { apiKey: 'voice-only' },
        webSearch: { apiKey: 'search-only' },
      },
    }
    const first = await store.connectServices(0, input, signal)
    assert.equal(first.settings.speechSettings.active, 'volcengine')
    assert.equal(first.settings.searchSettings.active, null)
    assert.equal(
      first.results.find(r => r.service === 'webSearch')?.errorCode,
      'permission',
    )
    denied = false
    const added = await store.connectServices(1, input, signal)
    assert.equal(added.settings.searchSettings.active, 'volcengine')
    assert.deepEqual(
      requests,
      new Map([
        ['Bearer ark-only', new Set(['ark.cn-beijing.volces.com'])],
        ['Bearer search-only', new Set(['open.feedcoopapi.com'])],
      ]),
    )
    const mixed = await store.connectServices(
      2,
      {
        provider: 'bailian',
        speech: false,
        webSearch: true,
        modelIds: [],
        credentials: { shared: { apiKey: 'synthetic', workspaceId: 'test' } },
      },
      signal,
    )
    assert.equal(mixed.settings.searchSettings.active, 'volcengine')
    assert.deepEqual(
      mixed.settings.conversationDefaults,
      first.settings.conversationDefaults,
    )
    const switched = await store.manageService(
      3,
      { action: 'switch', service: 'webSearch', provider: 'bailian' },
      signal,
    )
    assert.equal(switched.settings.searchSettings.active, 'bailian')
    denied = true
    const rejected = await store.manageService(
      4,
      { action: 'switch', service: 'webSearch', provider: 'volcengine' },
      signal,
    )
    assert.deepEqual(rejected.settings, switched.settings)
  } finally {
    await db.delete(user).where(eq(user.id, userId))
    await pools.close()
  }
})
