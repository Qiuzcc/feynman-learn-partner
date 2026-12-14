import { createClient, type Client, type Transaction } from '@libsql/client'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SettingsRepository } from './settings-repository'

let directory: string
let url: string
let repository: SettingsRepository
let client: Client

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'settings-repository-'))
  url = `file:${join(directory, 'settings.db')}`
  repository = new SettingsRepository({ url })
  client = createClient({ url })
})

afterEach(() => {
  vi.restoreAllMocks()
  repository.close()
  client.close()
  rmSync(directory, { recursive: true, force: true })
})

function createModels(
  models: Array<{
    modelId: string
    displayName?: string
    contextWindow?: number
    reasoningLevels?: Array<'off' | 'standard' | 'deep'>
  }> = [{ modelId: 'deepseek-chat' }],
) {
  return repository.createModels({
    providerId: 'deepseek',
    providerName: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    apiKey: 'sk-secret',
    models,
  })
}

function delayRollbackCompletion(): () => boolean {
  let completed = false
  const prototype = Object.getPrototypeOf(client) as Client
  const originalTransaction = prototype.transaction as (
    mode: 'write',
  ) => Promise<Transaction>
  vi.spyOn(prototype, 'transaction').mockImplementation(async function (
    this: Client,
  ) {
    const transaction = await originalTransaction.call(this, 'write')
    const rollback = transaction.rollback.bind(transaction)
    vi.spyOn(transaction, 'rollback').mockImplementation(async () => {
      await new Promise(resolve => setTimeout(resolve, 20))
      await rollback()
      completed = true
    })
    return transaction
  })
  return () => completed
}

describe('SettingsRepository', () => {
  it('builds a runtime config for an arbitrary model entry', async () => {
    const snapshot = await createModels([
      { modelId: 'model-b', contextWindow: 400_000, reasoningLevels: ['off', 'standard'] },
    ])
    const model = snapshot.models[0]!
    const runtime = await repository.buildRuntimeConfig({
      modelEntryId: model.id,
      reasoningLevel: 'standard',
      contextUsageLimit: 400_000,
    })
    expect(runtime).toMatchObject({ modelEntryId: model.id, reasoningLevel: 'standard', contextUsageLimit: 400_000 })
  })

  it('omits the reasoning level for models without reasoning levels', async () => {
    const snapshot = await createModels([{ modelId: 'custom-model' }])
    const runtime = await repository.buildRuntimeConfig({
      modelEntryId: snapshot.models[0]!.id,
      contextUsageLimit: null,
    })
    expect(runtime).not.toHaveProperty('reasoningLevel')
  })

  it.each([
    ['unknown model', null, null, 'Model not found'],
    ['unsupported level', 400_000, 'deep', 'Invalid reasoning level'],
    ['unsupported tier', 400_000, 'standard', 'Unsupported context usage limit'],
  ] as const)('rejects %s', async (_name, window, reasoningLevel, message) => {
    const snapshot = await createModels([
      { modelId: 'model-b', ...(window !== null ? { contextWindow: window } : {}), reasoningLevels: ['off', 'standard'] },
    ])
    await expect(repository.buildRuntimeConfig({
      modelEntryId: _name === 'unknown model' ? 'missing' : snapshot.models[0]!.id,
      ...(reasoningLevel ? { reasoningLevel } : {}),
      contextUsageLimit: _name === 'unsupported tier' ? 1_024_000 : null,
    })).rejects.toThrow(message)
  })

  it('returns an empty snapshot with safe defaults and no default runtime config', async () => {
    expect(await repository.isEmpty()).toBe(true)
    expect(await repository.getSnapshot()).toEqual({
      models: [],
      connections: [],
      webSearch: {
        provider: 'deepseek',
        apiKeyConfigured: false,
        status: 'untested',
      },
      conversationDefaults: {
        modelEntryId: null,
        reasoningLevel: 'standard',
        contextUsageLimit: 200_000,
      },
    })
    await expect(repository.getConversationRuntimeConfig()).rejects.toThrow(
      /default model/i,
    )
  })

  it('creates models without exposing the API key in snapshots or persistence', async () => {
    const snapshot = await createModels()

    expect(snapshot.connections).toHaveLength(1)
    expect(snapshot.connections[0]?.apiKeyConfigured).toBe(true)
    expect(snapshot.models).toHaveLength(1)
    expect(snapshot.models[0]).toMatchObject({
      connectionId: snapshot.connections[0]?.id,
      providerId: 'deepseek',
      providerName: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com',
      modelId: 'deepseek-chat',
      reasoningLevels: [],
      status: 'untested',
    })
    expect(JSON.stringify(snapshot)).not.toContain('sk-secret')
    expect(await repository.isEmpty()).toBe(false)

    repository.close()
    repository = new SettingsRepository({ url })
    expect(await repository.getSnapshot()).toEqual(snapshot)
    const keys = await client.execute('SELECT api_key FROM model_connections')
    expect(keys.rows[0]?.api_key).toBe('sk-secret')
  })

  it('reuses a connection for the same provider and base URL and rotates its key', async () => {
    await createModels()
    const snapshot = await repository.createModels({
      providerId: 'deepseek',
      providerName: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com',
      models: [{ modelId: 'deepseek-reasoner' }],
    })

    expect(snapshot.connections).toHaveLength(1)
    expect(snapshot.models).toHaveLength(2)
    expect(new Set(snapshot.models.map(model => model.connectionId)).size).toBe(
      1,
    )
    expect(snapshot.connections[0]?.apiKeyConfigured).toBe(true)

    const rotated = await repository.updateModel(snapshot.models[0]!.id, {
      apiKey: 'sk-rotated',
    })
    expect(rotated.connections[0]?.apiKeyConfigured).toBe(true)
    const keys = await client.execute('SELECT api_key FROM model_connections')
    expect(keys.rows[0]?.api_key).toBe('sk-rotated')
    expect(JSON.stringify(rotated)).not.toContain('sk-rotated')
  })

  it('creates separate connections when the provider or base URL differs', async () => {
    await createModels()
    const snapshot = await repository.createModels({
      providerId: 'deepseek',
      providerName: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com/v1',
      models: [{ modelId: 'deepseek-chat' }],
    })

    expect(snapshot.connections).toHaveLength(2)
    expect(
      snapshot.connections.map(connection => connection.baseUrl),
    ).toContain('https://api.deepseek.com/v1')
  })

  it('exposes the connection API key only through the server-only accessor', async () => {
    const snapshot = await createModels()
    const connectionId = snapshot.connections[0]!.id

    expect(await repository.getConnectionApiKey(connectionId)).toBe('sk-secret')
    expect(await repository.getConnectionApiKey('missing')).toBeNull()
    expect(await repository.getSnapshot()).toEqual(snapshot)
    expect(JSON.stringify(await repository.getSnapshot())).not.toContain(
      'sk-secret',
    )
  })

  it.each([
    {
      operation: 'createModels',
      fail: (
        snapshot: Awaited<ReturnType<SettingsRepository['createModels']>>,
      ) =>
        repository.createModels({
          providerId: 'deepseek',
          providerName: 'DeepSeek',
          baseUrl: 'https://api.deepseek.com',
          models: [{ modelId: snapshot.models[0]!.modelId }],
        }),
    },
    {
      operation: 'updateModel',
      fail: () => repository.updateModel('missing', { displayName: 'No' }),
    },
    {
      operation: 'deleteModel',
      fail: () => repository.deleteModel('missing'),
    },
  ])(
    'awaits rollback before rejecting a failed $operation operation',
    async ({ fail }) => {
      const snapshot = await createModels()
      const rollbackCompleted = delayRollbackCompletion()

      await expect(fail(snapshot)).rejects.toThrow()

      expect(rollbackCompleted()).toBe(true)
      expect(await repository.getSnapshot()).toEqual(snapshot)
    },
  )

  it('rolls back all models and the new connection when any insert fails', async () => {
    await repository.getSnapshot()
    await client.execute(`
      CREATE TRIGGER reject_model BEFORE INSERT ON model_entries
      WHEN NEW.model_id = 'reject-me'
      BEGIN SELECT RAISE(ABORT, 'forced model failure'); END
    `)

    await expect(
      createModels([{ modelId: 'first' }, { modelId: 'reject-me' }]),
    ).rejects.toThrow(/forced model failure/i)

    expect((await repository.getSnapshot()).models).toEqual([])
    expect((await repository.getSnapshot()).connections).toEqual([])
    expect(await repository.isEmpty()).toBe(true)
  })

  it('refuses to delete the default model and allows deleting a non-default model', async () => {
    const snapshot = await createModels([
      { modelId: 'first' },
      { modelId: 'second' },
    ])
    const defaultModelId = snapshot.models[0]!.id
    await repository.saveConversationDefaults({
      modelEntryId: defaultModelId,
      reasoningLevel: 'standard',
      contextUsageLimit: 200_000,
    })

    await expect(repository.deleteModel(defaultModelId)).rejects.toThrow(
      /default model/i,
    )
    expect((await repository.getSnapshot()).models).toHaveLength(2)

    const afterDelete = await repository.deleteModel(snapshot.models[1]!.id)
    expect(afterDelete.models.map(model => model.id)).toEqual([defaultModelId])
  })

  it('saves defaults and derives runtime config including an explicit context limit', async () => {
    const snapshot = await createModels([
      {
        modelId: 'deepseek-chat',
        contextWindow: 1_024_000,
        reasoningLevels: ['off', 'standard', 'deep'],
      },
    ])
    const modelEntryId = snapshot.models[0]!.id
    const saved = await repository.saveConversationDefaults({
      modelEntryId,
      reasoningLevel: 'deep',
      contextUsageLimit: 400_000,
    })

    expect(saved.conversationDefaults).toEqual({
      modelEntryId,
      reasoningLevel: 'deep',
      contextUsageLimit: 400_000,
    })
    expect(await repository.getConversationRuntimeConfig()).toEqual({
      modelEntryId,
      connectionId: snapshot.connections[0]!.id,
      providerId: 'deepseek',
      providerName: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com',
      modelId: 'deepseek-chat',
      reasoningLevel: 'deep',
      contextUsageLimit: 400_000,
    })

    await repository.saveConversationDefaults({
      modelEntryId,
      reasoningLevel: 'standard',
      contextUsageLimit: null,
    })
    expect(
      (await repository.getConversationRuntimeConfig()).contextUsageLimit,
    ).toBeNull()
    expect(
      (await repository.getSnapshot()).conversationDefaults.contextUsageLimit,
    ).toBeNull()
  })

  it('keeps an unknown context window null and omits reasoning for custom models', async () => {
    const snapshot = await repository.createModels({
      providerId: 'custom',
      providerName: 'Custom',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-custom-secret',
      models: [{ modelId: 'custom-model', displayName: 'Custom Model' }],
    })
    const modelEntryId = snapshot.models[0]!.id
    expect(snapshot.models[0]?.contextWindow).toBeUndefined()

    await repository.saveConversationDefaults({
      modelEntryId,
      contextUsageLimit: null,
    })
    const runtime = await repository.getConversationRuntimeConfig()
    expect(runtime.contextUsageLimit).toBeNull()
    expect(runtime).not.toHaveProperty('reasoningLevel')
  })

  it('updates model capabilities and display name while an empty key preserves the old key', async () => {
    const snapshot = await createModels()
    const modelId = snapshot.models[0]!.id
    const updated = await repository.updateModel(modelId, {
      displayName: 'My model',
      contextWindow: 500_000,
      reasoningLevels: ['standard', 'deep'],
      apiKey: '',
    })

    expect(updated.models[0]).toMatchObject({
      id: modelId,
      displayName: 'My model',
      contextWindow: 500_000,
      reasoningLevels: ['standard', 'deep'],
    })
    expect(updated.connections[0]?.apiKeyConfigured).toBe(true)
    const keys = await client.execute('SELECT api_key FROM model_connections')
    expect(keys.rows[0]?.api_key).toBe('sk-secret')
    await expect(
      repository.updateModel('missing', { displayName: 'No' }),
    ).rejects.toThrow(/model.*not found/i)
  })

  it('can clear a previously configured context window and reasoning levels', async () => {
    const snapshot = await createModels()
    const modelId = snapshot.models[0]!.id
    await repository.updateModel(modelId, {
      contextWindow: 500_000,
      reasoningLevels: ['standard'],
    })
    const updated = await repository.updateModel(modelId, {
      contextWindow: null,
      reasoningLevels: [],
    })
    expect(updated.models[0]).not.toHaveProperty('contextWindow')
    expect(updated.models[0]?.reasoningLevels).toEqual([])
  })

  it('saves the web search key without exposing it and remains non-empty after reopening', async () => {
    const snapshot = await repository.saveWebSearchKey('sk-web-secret')

    expect(snapshot.webSearch).toEqual({
      provider: 'deepseek',
      apiKeyConfigured: true,
      status: 'connected',
      lastTestedAt: expect.any(String),
    })
    expect(JSON.stringify(snapshot)).not.toContain('sk-web-secret')
    expect(await repository.isEmpty()).toBe(false)

    repository.close()
    repository = new SettingsRepository({ url })
    expect(await repository.isEmpty()).toBe(false)
    expect((await repository.getSnapshot()).webSearch.apiKeyConfigured).toBe(
      true,
    )
  })

  it('uses the default context tier when defaults omit it', async () => {
    const snapshot = await createModels()
    const saved = await repository.saveConversationDefaults({
      modelEntryId: snapshot.models[0]!.id,
    })
    expect(saved.conversationDefaults).toEqual({
      modelEntryId: snapshot.models[0]!.id,
      reasoningLevel: 'standard',
      contextUsageLimit: 200_000,
    })
  })

  it.each([1, 128_000, 500_000])(
    'rejects unsupported context limit %s without changing defaults',
    async contextUsageLimit => {
      const snapshot = await createModels()
      await expect(
        repository.saveConversationDefaults({
          modelEntryId: snapshot.models[0]!.id,
          contextUsageLimit: contextUsageLimit as number,
        }),
      ).rejects.toThrow(/context/i)
      expect((await repository.getSnapshot()).conversationDefaults).toEqual({
        modelEntryId: null,
        reasoningLevel: 'standard',
        contextUsageLimit: 200_000,
      })
    },
  )

  it('rejects defaults referencing a missing model', async () => {
    await expect(
      repository.saveConversationDefaults({
        modelEntryId: 'missing',
        contextUsageLimit: 200_000,
      }),
    ).rejects.toThrow(/model/i)
  })
})
