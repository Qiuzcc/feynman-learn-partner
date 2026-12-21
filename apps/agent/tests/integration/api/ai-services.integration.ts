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
    await db
      .insert(user)
      .values({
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
