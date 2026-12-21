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
      modelTester: async ({ models }) =>
        models.map(({ modelId }) => ({ modelId, success: true })),
      openSpeech(_, emit) {
        emit(fail ? { type: 'error', code: 'auth' } : { type: 'ready' })
        return { send() {}, async finish() {}, abort() {} }
      },
    },
  )
  const signal = new AbortController().signal
  const target = { service: 'speech', provider: 'volcengine' } as const
  try {
    await db
      .insert(user)
      .values({
        id: userId,
        email: userId + '@test.invalid',
        name: 'test',
        emailVerified: true,
      })
    const modelIds = ['qwen3.7-plus', 'qwen4-max']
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
