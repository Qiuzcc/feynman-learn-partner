import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { prepareBackendDatabase } from '../../helpers/backend'
import { user, bailianCredentials } from '../../../src/db/schema'
import { createCredentials } from '../../../src/services/settings/credentials'
import { SettingsStore } from '../../../src/services/settings/settings'
import { createSpeechResolver } from '../../../src/services/settings/speech'
test('追加、切换、重测和模型轮换隔离', async () => {
  const pools = await prepareBackendDatabase(),
    db = pools.db,
    userId = randomUUID()
  const credentials = createCredentials(randomBytes(32).toString('base64'))
  let fail = false
  const store = new SettingsStore(
    { userId },
    {
      db,
      credentials,
      modelTester: async ({ models, apiKey }) =>
        models.map(({ modelId }) =>
          apiKey === 'bad-replacement' && modelId === 'qwen4-max'
            ? { modelId, success: false, error: 'permission' }
            : { modelId, success: true },
        ),
      openSpeech(_, emit) {
        emit(fail ? { type: 'error', code: 'auth' } : { type: 'ready' })
        return { send() {}, async finish() {}, abort() {} }
      },
    },
  )
  const signal = new AbortController().signal
  const target = { service: 'speech', provider: 'volcengine' } as const
  try {
    await db.insert(user).values({
      id: userId,
      email: userId + '@test.invalid',
      name: 'test',
      emailVerified: true,
    })
    const modelIds = ['qwen3.8-flash', 'qwen4-max']
    const a = await store.connectServices(
      0,
      {
        provider: 'bailian',
        modelIds,
        speech: true,
        webSearch: false,
        credentials: { shared: { apiKey: 'fake-old', workspaceId: 'ws' } },
      },
      signal,
    )
    await store.manageService(
      1,
      { action: 'add', ...target, credential: { apiKey: 'fake-second' } },
      signal,
    )
    assert.equal((await store.getSpeech()).active, 'bailian')
    fail = true
    assert.equal(
      (await store.manageService(2, { action: 'switch', ...target }, signal))
        .settings.version,
      2,
    )
    assert.equal(
      (await store.manageService(2, { action: 'retest', ...target }, signal))
        .settings.version,
      3,
    )
    assert.equal((await store.getSpeech()).active, 'bailian')
    const rotate = {
      action: 'replace',
      service: 'models',
      connectionId: a.settings.connections[0]!.id,
      apiKey: 'fake-new',
    } as const
    await assert.rejects(
      store.manageService(
        3,
        { ...rotate, confirmedModelIds: [modelIds[0]!] },
        signal,
      ),
    )
    const failed = await store.manageService(
      3,
      { ...rotate, apiKey: 'bad-replacement', confirmedModelIds: modelIds },
      signal,
    )
    assert.equal(failed.settings.version, 3)
    assert.equal(failed.results.filter(r => r.status === 'failed').length, 1)
    for (const m of a.settings.models) {
      assert.equal(
        (
          await store.runtimeModel({
            modelEntryId: m.id,
            connectionId: m.connectionId,
          })
        ).apiKey,
        'fake-old',
      )
    }
    await store.manageService(
      3,
      { ...rotate, confirmedModelIds: modelIds },
      signal,
    )
    assert.equal(
      (
        await db
          .select()
          .from(bailianCredentials)
          .where(eq(bailianCredentials.userId, userId))
      ).length,
      2,
    )
    assert.equal(
      (
        await createSpeechResolver({ db, credentials })({
          kind: 'member' as const,
          userId,
          resourceId: userId,
        })
      ).apiKey,
      'fake-old',
    )
    fail = false
    await store.manageService(4, { action: 'switch', ...target }, signal)
    assert.equal((await store.getSpeech()).active, 'volcengine')
  } finally {
    await db.delete(user).where(eq(user.id, userId))
    await pools.close()
  }
})

test('同名 GLM 模型按平台解析，删除一个平台的连接不影响其余两家', async t => {
  const pools = await prepareBackendDatabase()
  const userId = randomUUID()
  const { db } = pools
  t.after(async () => {
    await db.delete(user).where(eq(user.id, userId))
    await pools.close()
  })
  await db.insert(user).values({
    id: userId,
    email: userId + '@test.invalid',
    name: 'test',
    emailVerified: true,
  })
  const store = new SettingsStore(
    { userId },
    {
      db,
      credentials: createCredentials(randomBytes(32).toString('base64')),
      modelTester: async ({ models }) =>
        models.map(({ modelId }) => ({ modelId, success: true })),
    },
  )
  const signal = new AbortController().signal
  const first = await store.createModels(0, {
    providerId: 'glm',
    providerName: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    apiKey: 'test-glm',
    models: [{ modelId: 'glm-5.4', displayName: 'GLM-5.4' }],
  })
  const base = { speech: false, webSearch: false }
  await store.connectServices(
    1,
    {
      ...base,
      provider: 'bailian',
      modelIds: ['glm-5.4'],
      credentials: { shared: { apiKey: 'test-bailian', workspaceId: 'test' } },
    },
    signal,
  )
  const { settings } = await store.connectServices(
    2,
    {
      ...base,
      provider: 'volcengine',
      modelIds: ['glm-5-4-261123'],
      credentials: { models: { apiKey: 'test-volcengine' } },
    },
    signal,
  )
  assert.equal(settings.models.length, 3)
  assert.deepEqual(settings.conversationDefaults, first.conversationDefaults)
  assert.equal(new Set(settings.models.map(m => m.connectionId)).size, 3)
  const check = async (models: typeof settings.models) => {
    for (const m of models) {
      const { apiKey, config } = await store.runtimeModel({
        modelEntryId: m.id,
        connectionId: m.connectionId,
      })
      assert.equal(apiKey, 'test-' + m.providerId)
      assert.equal(
        config.modelId,
        m.providerId === 'volcengine' ? 'glm-5-4-261123' : 'glm-5.4',
      )
    }
  }
  await check(settings.models)
  await assert.rejects(store.deleteModel(3, first.models[0]!.id), {
    status: 409,
  })
  const removed = settings.models.find(m => m.providerId === 'bailian')!
  const remaining = await store.deleteModel(3, removed.id)
  assert.equal(remaining.models.length, 2)
  assert(!remaining.connections.some(c => c.id === removed.connectionId))
  await check(remaining.models)
})
