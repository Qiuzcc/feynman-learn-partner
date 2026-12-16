import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createClient } from '@libsql/client'
import { Hono } from 'hono'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  SettingsService,
  type SettingsServiceOptions,
} from './settings-service'
import { SettingsRepository } from './settings-repository'
import type { CreateModelsInput, ModelTestResult } from '@feynman-learn-partner/contracts'
import { createSettingsRoutes } from './settings-routes'
import { PROVIDER_PRESETS } from './provider-presets'
import type { ModelTestInput } from './model-connection-tester'

let directory: string
let repository: SettingsRepository
let modelTester: ReturnType<
  typeof vi.fn<(input: ModelTestInput) => Promise<ModelTestResult[]>>
>
let webSearchTester: ReturnType<typeof vi.fn<(apiKey: string) => Promise<void>>>
let app: Hono

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'settings-routes-'))
  repository = new SettingsRepository({
    url: `file:${join(directory, 'settings.db')}`,
  })
  modelTester = vi.fn(async (input: ModelTestInput) =>
    input.models.map(({ modelId }) => ({ modelId, success: true })),
  )
  webSearchTester = vi.fn(async () => undefined)
  const options: SettingsServiceOptions = {
    modelTester,
    webSearchTester,
  }
  const service = new SettingsService(repository, options)
  app = new Hono()
  for (const route of createSettingsRoutes(service)) {
    if (!('handler' in route)) throw new Error('Expected a Hono route handler')
    app.on([route.method], route.path, route.handler)
  }
})

afterEach(() => {
  repository.close()
  rmSync(directory, { recursive: true, force: true })
})

function request(path: string, method = 'GET', body?: unknown) {
  return app.request(path, {
    method,
    ...(body === undefined
      ? {}
      : {
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
  })
}

const modelInput = {
  providerId: 'deepseek',
  providerName: 'DeepSeek',
  baseUrl: 'https://api.deepseek.com',
  apiKey: 'sk-secret',
  models: [{ modelId: 'deepseek-chat' }],
} satisfies CreateModelsInput

async function failSuccessfulStatusWrites(operation: 'INSERT' | 'UPDATE') {
  await repository.getSnapshot()
  const client = createClient({
    url: `file:${join(directory, 'settings.db')}`,
  })
  try {
    await client.executeMultiple(`
      CREATE TRIGGER fail_successful_status
      BEFORE ${operation} ON model_entries
      WHEN NEW.status = 'connected'
      BEGIN
        SELECT RAISE(ABORT, 'injected status write failure');
      END;
    `)
  } finally {
    client.close()
  }
}

describe('settings routes', () => {
  it('returns presets and only configured indicators, never API keys', async () => {
    await repository.createModels({
      providerId: 'deepseek',
      providerName: 'DeepSeek',
      baseUrl: 'https://api.deepseek.com',
      apiKey: 'sk-secret',
      models: [{ modelId: 'deepseek-chat' }],
    })
    await repository.saveWebSearchKey('sk-search-secret')

    const response = await request('/settings')

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toMatchObject({
      providerPresets: PROVIDER_PRESETS,
      models: [{ modelId: 'deepseek-chat' }],
      connections: [{ apiKeyConfigured: true }],
      webSearch: { apiKeyConfigured: true },
    })
    expect(JSON.stringify(body)).not.toContain('sk-secret')
    expect(JSON.stringify(body)).not.toContain('sk-search-secret')
  })

  it('tests every model before atomically creating models', async () => {
    const events: string[] = []
    modelTester.mockImplementation(async input => {
      events.push('test')
      return input.models.map(({ modelId }) => ({ modelId, success: true }))
    })
    const createModels = repository.createModels.bind(repository)
    vi.spyOn(repository, 'createModels').mockImplementation(
      async (input, tested) => {
        events.push('save')
        return createModels(input, tested)
      },
    )

    const response = await request('/settings/models', 'POST', modelInput)

    expect(response.status).toBe(200)
    expect(modelTester).toHaveBeenCalledWith({
      apiKey: 'sk-secret',
      models: [
        { modelId: 'deepseek-chat', baseUrl: 'https://api.deepseek.com' },
      ],
    })
    const body = await response.json()
    expect(body).toMatchObject({
      providerPresets: PROVIDER_PRESETS,
      models: [
        {
          modelId: 'deepseek-chat',
          status: 'connected',
          lastTestedAt: expect.any(String),
        },
      ],
      connections: [{ apiKeyConfigured: true }],
    })
    expect(events).toEqual(['test', 'save'])
    expect(JSON.stringify(body)).not.toContain('sk-secret')
  })

  it('returns 502 and persists nothing when any model test fails', async () => {
    modelTester.mockResolvedValue([
      { modelId: 'deepseek-chat', success: true },
      {
        modelId: 'deepseek-reasoner',
        success: false,
        error: 'Invalid key [redacted]',
      },
    ])
    const create = vi.spyOn(repository, 'createModels')

    const response = await request('/settings/models', 'POST', {
      ...modelInput,
      models: [...modelInput.models, { modelId: 'deepseek-reasoner' }],
    })

    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({
      error: 'Invalid key [redacted]',
      results: [
        { modelId: 'deepseek-chat', success: true },
        {
          modelId: 'deepseek-reasoner',
          success: false,
          error: 'Invalid key [redacted]',
        },
      ],
    })
    expect(create).not.toHaveBeenCalled()
    expect(await repository.isEmpty()).toBe(true)
  })

  it('preserves preset capabilities and sanitizes per-model batch failures', async () => {
    modelTester.mockResolvedValue([
      {
        modelId: 'reasoner',
        success: false,
        error: 'bad sk-secret [redacted] sk-secret',
      },
    ])
    const response = await request('/settings/models', 'POST', {
      ...modelInput,
      models: [
        {
          modelId: 'reasoner',
          contextWindow: 400_000,
          reasoningLevels: ['off', 'standard', 'deep'],
        },
      ],
    })
    expect(response.status, await response.clone().text()).toBe(502)
    expect(await response.json()).toEqual({
      error: 'bad [redacted] [redacted] [redacted]',
      results: [
        {
          modelId: 'reasoner',
          success: false,
          error: 'bad [redacted] [redacted] [redacted]',
        },
      ],
    })
    expect(await repository.isEmpty()).toBe(true)

    modelTester.mockResolvedValue([{ modelId: 'reasoner', success: true }])
    const success = await request('/settings/models', 'POST', {
      ...modelInput,
      models: [
        {
          modelId: 'reasoner',
          contextWindow: 400_000,
          reasoningLevels: ['off', 'standard', 'deep'],
        },
      ],
    })
    expect(success.status).toBe(200)
    expect((await success.json()).models[0]).toMatchObject({
      contextWindow: 400_000,
      reasoningLevels: ['off', 'standard', 'deep'],
    })
  })

  it('reuses the stored key when adding a model to an existing connection', async () => {
    await repository.createModels({
      ...modelInput,
      models: [{ modelId: 'deepseek-chat' }],
    })

    const response = await request('/settings/models', 'POST', {
      ...modelInput,
      apiKey: undefined,
      models: [{ modelId: 'deepseek-reasoner' }],
    })

    expect(response.status).toBe(200)
    expect(modelTester).toHaveBeenCalledWith({
      apiKey: 'sk-secret',
      models: [
        { modelId: 'deepseek-reasoner', baseUrl: 'https://api.deepseek.com' },
      ],
    })
  })

  it('does not rotate an existing connection key when an existing sibling model fails', async () => {
    const snapshot = await repository.createModels({
      ...modelInput,
      models: [{ modelId: 'deepseek-chat' }, { modelId: 'deepseek-reasoner' }],
    })
    modelTester.mockImplementation(async (input): Promise<ModelTestResult[]> =>
      input.models.map(({ modelId }): ModelTestResult =>
        modelId === 'deepseek-reasoner'
          ? {
              modelId,
              success: false,
              error: 'Sibling model rejected the key',
            }
          : { modelId, success: true },
      ),
    )
    const create = vi.spyOn(repository, 'createModels')

    const response = await request('/settings/models', 'POST', {
      ...modelInput,
      apiKey: 'sk-rotated',
      models: [{ modelId: 'deepseek-flash' }],
    })

    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({
      error: 'Sibling model rejected the key',
      results: [
        { modelId: 'deepseek-chat', success: true },
        {
          modelId: 'deepseek-reasoner',
          success: false,
          error: 'Sibling model rejected the key',
        },
        { modelId: 'deepseek-flash', success: true },
      ],
    })
    expect(modelTester).toHaveBeenCalledWith({
      apiKey: 'sk-rotated',
      models: [
        { modelId: 'deepseek-chat', baseUrl: modelInput.baseUrl },
        { modelId: 'deepseek-reasoner', baseUrl: modelInput.baseUrl },
        { modelId: 'deepseek-flash', baseUrl: modelInput.baseUrl },
      ],
    })
    expect(create).not.toHaveBeenCalled()
    expect(
      await repository.getConnectionApiKey(snapshot.connections[0]!.id),
    ).toBe('sk-secret')
    expect(
      (await repository.getSnapshot()).models.map(model => model.modelId),
    ).toEqual(['deepseek-chat', 'deepseek-reasoner'])
  })

  it('preserves failed and untested siblings when adding without key rotation', async () => {
    const snapshot = await repository.createModels(modelInput)
    const client = createClient({
      url: `file:${join(directory, 'settings.db')}`,
    })
    try {
      await client.execute({
        sql: `INSERT INTO model_entries
          (id, connection_id, provider_id, provider_name, base_url, model_id,
           status, last_tested_at, last_error)
          VALUES (?, ?, ?, ?, ?, ?, 'error', '2026-01-01T00:00:00.000Z', 'Old failure')`,
        args: [
          'failed-sibling',
          snapshot.connections[0]!.id,
          modelInput.providerId,
          modelInput.providerName,
          modelInput.baseUrl,
          'failed-model',
        ],
      })
    } finally {
      client.close()
    }
    const before = await repository.getSnapshot()

    const response = await request('/settings/models', 'POST', {
      ...modelInput,
      apiKey: undefined,
      models: [{ modelId: 'deepseek-reasoner' }],
    })

    expect(response.status).toBe(200)
    expect(modelTester).toHaveBeenCalledWith({
      apiKey: 'sk-secret',
      models: [{ modelId: 'deepseek-reasoner', baseUrl: modelInput.baseUrl }],
    })
    const after = await repository.getSnapshot()
    expect(
      after.models.find(model => model.modelId === 'deepseek-chat'),
    ).toEqual(before.models.find(model => model.modelId === 'deepseek-chat'))
    expect(
      after.models.find(model => model.modelId === 'failed-model'),
    ).toEqual(before.models.find(model => model.modelId === 'failed-model'))
    expect(
      after.models.find(model => model.modelId === 'deepseek-reasoner'),
    ).toMatchObject({
      status: 'connected',
      lastTestedAt: expect.any(String),
    })
  })

  it('rolls back model creation when persisting connected status fails', async () => {
    await failSuccessfulStatusWrites('INSERT')

    const response = await request('/settings/models', 'POST', modelInput)

    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'Internal server error' })
    expect(await repository.isEmpty()).toBe(true)
  })

  it('rolls back model metadata and key changes when connected status fails', async () => {
    const before = await repository.createModels(modelInput)
    await failSuccessfulStatusWrites('UPDATE')

    const response = await request(
      `/settings/models/${before.models[0]!.id}`,
      'PUT',
      {
        displayName: 'Should roll back',
        apiKey: 'sk-rotated',
      },
    )

    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'Internal server error' })
    expect(await repository.getSnapshot()).toEqual(before)
    expect(
      await repository.getConnectionApiKey(before.connections[0]!.id),
    ).toBe('sk-secret')
  })

  it('rejects creation with non-empty custom model reasoning levels', async () => {
    const create = vi.spyOn(repository, 'createModels')

    const response = await request('/settings/models', 'POST', {
      ...modelInput,
      providerId: 'custom',
      models: [{ modelId: 'custom-model', reasoningLevels: ['standard'] }],
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      error: 'Custom models do not support reasoning levels',
    })
    expect(create).not.toHaveBeenCalled()
    expect(modelTester).not.toHaveBeenCalled()
    expect(await repository.isEmpty()).toBe(true)
  })

  it('rejects creation when any custom model has non-empty reasoning levels', async () => {
    const create = vi.spyOn(repository, 'createModels')

    const response = await request('/settings/models', 'POST', {
      ...modelInput,
      providerId: 'custom',
      models: [
        { modelId: 'custom-model' },
        { modelId: 'another-custom-model', reasoningLevels: ['deep'] },
      ],
    })

    expect(response.status).toBe(400)
    expect(create).not.toHaveBeenCalled()
    expect(await repository.isEmpty()).toBe(true)
  })

  it('rejects creation without any usable API key', async () => {
    const response = await request('/settings/models', 'POST', {
      ...modelInput,
      apiKey: '',
    })

    expect(response.status).toBe(400)
    expect(modelTester).not.toHaveBeenCalled()
    expect(await repository.isEmpty()).toBe(true)
  })

  it('tests the stored key before updating model metadata without changing it', async () => {
    const snapshot = await repository.createModels(modelInput)
    const id = snapshot.models[0]!.id

    const response = await request(`/settings/models/${id}`, 'PUT', {
      displayName: 'My model',
      contextWindow: null,
    })

    expect(response.status).toBe(200)
    expect(modelTester).toHaveBeenCalledWith({
      apiKey: 'sk-secret',
      models: [
        { modelId: 'deepseek-chat', baseUrl: 'https://api.deepseek.com' },
      ],
    })
    expect(
      await repository.getConnectionApiKey(snapshot.connections[0]!.id),
    ).toBe('sk-secret')
    const body = await response.json()
    expect(body).toMatchObject({
      models: [
        {
          id,
          displayName: 'My model',
          status: 'connected',
          lastTestedAt: expect.any(String),
        },
      ],
    })
    expect(JSON.stringify(body)).not.toContain('sk-secret')
  })

  it('does not update a model when testing its stored key fails', async () => {
    const snapshot = await repository.createModels(modelInput)
    const id = snapshot.models[0]!.id
    modelTester.mockResolvedValue([
      { modelId: 'deepseek-chat', success: false, error: 'Unauthorized' },
    ])
    const update = vi.spyOn(repository, 'updateModel')

    const response = await request(`/settings/models/${id}`, 'PUT', {
      displayName: 'Should not persist',
    })

    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({
      error: 'Unauthorized',
      results: [
        { modelId: 'deepseek-chat', success: false, error: 'Unauthorized' },
      ],
    })
    expect(modelTester).toHaveBeenCalledWith({
      apiKey: 'sk-secret',
      models: [
        { modelId: 'deepseek-chat', baseUrl: 'https://api.deepseek.com' },
      ],
    })
    expect(update).not.toHaveBeenCalled()
    const after = await repository.getSnapshot()
    expect(after.models[0]).toMatchObject({
      id,
      status: 'error',
      lastTestedAt: expect.any(String),
      lastError: 'Unauthorized',
    })
    expect(after.models[0]).not.toHaveProperty('displayName')
    expect(
      await repository.getConnectionApiKey(snapshot.connections[0]!.id),
    ).toBe('sk-secret')
  })

  it('tests a rotated key before updating the model', async () => {
    const snapshot = await repository.createModels(modelInput)
    const id = snapshot.models[0]!.id

    const response = await request(`/settings/models/${id}`, 'PUT', {
      apiKey: 'sk-rotated',
    })

    expect(response.status, await response.clone().text()).toBe(200)
    expect(modelTester).toHaveBeenCalledWith({
      apiKey: 'sk-rotated',
      models: [
        { modelId: 'deepseek-chat', baseUrl: 'https://api.deepseek.com' },
      ],
    })
    expect(
      await repository.getConnectionApiKey(snapshot.connections[0]!.id),
    ).toBe('sk-rotated')
  })

  it('tests every model on a shared connection before rotating its key', async () => {
    const snapshot = await repository.createModels({
      ...modelInput,
      models: [{ modelId: 'deepseek-chat' }, { modelId: 'deepseek-reasoner' }],
    })
    const id = snapshot.models[0]!.id

    const response = await request(`/settings/models/${id}`, 'PUT', {
      apiKey: 'sk-rotated',
    })

    expect(response.status).toBe(200)
    expect(modelTester).toHaveBeenCalledWith({
      apiKey: 'sk-rotated',
      models: [
        { modelId: 'deepseek-chat', baseUrl: modelInput.baseUrl },
        { modelId: 'deepseek-reasoner', baseUrl: modelInput.baseUrl },
      ],
    })
  })

  it('does not rotate a shared key when an existing sibling model fails', async () => {
    const snapshot = await repository.createModels({
      ...modelInput,
      models: [{ modelId: 'deepseek-chat' }, { modelId: 'deepseek-reasoner' }],
    })
    const id = snapshot.models[0]!.id
    modelTester.mockImplementation(async (input): Promise<ModelTestResult[]> =>
      input.models.map(({ modelId }): ModelTestResult =>
        modelId === 'deepseek-reasoner'
          ? {
              modelId,
              success: false,
              error: 'Sibling model rejected the key',
            }
          : { modelId, success: true },
      ),
    )
    const update = vi.spyOn(repository, 'updateModel')

    const response = await request(`/settings/models/${id}`, 'PUT', {
      apiKey: 'sk-rotated',
      displayName: 'Should not persist',
    })

    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({
      error: 'Sibling model rejected the key',
      results: [
        { modelId: 'deepseek-chat', success: true },
        {
          modelId: 'deepseek-reasoner',
          success: false,
          error: 'Sibling model rejected the key',
        },
      ],
    })
    expect(update).not.toHaveBeenCalled()
    expect(
      await repository.getConnectionApiKey(snapshot.connections[0]!.id),
    ).toBe('sk-secret')
    const after = await repository.getSnapshot()
    expect(after.models).toEqual([
      expect.objectContaining({
        modelId: 'deepseek-chat',
        status: 'connected',
        lastTestedAt: expect.any(String),
      }),
      expect.objectContaining({
        modelId: 'deepseek-reasoner',
        status: 'error',
        lastError: 'Sibling model rejected the key',
        lastTestedAt: expect.any(String),
      }),
    ])
    expect(after.models[1]).not.toHaveProperty('displayName')
  })

  it('rejects updates with non-empty custom model reasoning levels', async () => {
    const snapshot = await repository.createModels({
      ...modelInput,
      providerId: 'custom',
    })
    const id = snapshot.models[0]!.id
    const update = vi.spyOn(repository, 'updateModel')

    const response = await request(`/settings/models/${id}`, 'PUT', {
      reasoningLevels: ['standard'],
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({
      error: 'Custom models do not support reasoning levels',
    })
    expect(update).not.toHaveBeenCalled()
    expect(modelTester).not.toHaveBeenCalled()
    expect((await repository.getSnapshot()).models).toEqual(snapshot.models)
  })

  it('clears provider model reasoning levels when an empty list is sent', async () => {
    const snapshot = await repository.createModels({
      ...modelInput,
      models: [{ modelId: 'deepseek-chat', reasoningLevels: ['standard'] }],
    })
    const id = snapshot.models[0]!.id

    const response = await request(`/settings/models/${id}`, 'PUT', {
      reasoningLevels: [],
    })

    expect(response.status).toBe(200)
    expect((await response.json()).models[0].reasoningLevels).toEqual([])
  })

  it('keeps the stored key when an update sends a blank key', async () => {
    const snapshot = await repository.createModels(modelInput)
    const id = snapshot.models[0]!.id

    const response = await request(`/settings/models/${id}`, 'PUT', {
      apiKey: '   ',
    })

    expect(response.status).toBe(200)
    expect(modelTester).toHaveBeenCalledWith({
      apiKey: 'sk-secret',
      models: [
        { modelId: 'deepseek-chat', baseUrl: 'https://api.deepseek.com' },
      ],
    })
    expect(
      await repository.getConnectionApiKey(snapshot.connections[0]!.id),
    ).toBe('sk-secret')
  })

  it('does not update a model when its new key fails testing', async () => {
    const snapshot = await repository.createModels(modelInput)
    const id = snapshot.models[0]!.id
    modelTester.mockResolvedValue([
      { modelId: 'deepseek-chat', success: false, error: 'Unauthorized' },
    ])
    const update = vi.spyOn(repository, 'updateModel')

    const response = await request(`/settings/models/${id}`, 'PUT', {
      apiKey: 'sk-invalid',
      displayName: 'Should not persist',
    })

    expect(response.status).toBe(502)
    expect(update).not.toHaveBeenCalled()
    expect(
      await repository.getConnectionApiKey(snapshot.connections[0]!.id),
    ).toBe('sk-secret')
  })

  it('tests web search before saving its key', async () => {
    const events: string[] = []
    webSearchTester.mockImplementation(async () => {
      events.push('test')
    })
    const saveWebSearchKey = repository.saveWebSearchKey.bind(repository)
    vi.spyOn(repository, 'saveWebSearchKey').mockImplementation(
      async apiKey => {
        events.push('save')
        return saveWebSearchKey(apiKey)
      },
    )

    const response = await request('/settings/web-search', 'PUT', {
      apiKey: 'sk-search-secret',
    })

    expect(response.status).toBe(200)
    expect(webSearchTester).toHaveBeenCalledWith('sk-search-secret')
    expect(events).toEqual(['test', 'save'])
    const body = await response.json()
    expect(body).toMatchObject({
      webSearch: {
        apiKeyConfigured: true,
        status: 'connected',
        lastTestedAt: expect.any(String),
      },
    })
    expect(body.webSearch).not.toHaveProperty('lastError')
    expect(JSON.stringify(body)).not.toContain('sk-search-secret')
    expect((await request('/settings')).status).toBe(200)
    expect((await repository.getSnapshot()).webSearch).toEqual(body.webSearch)
  })

  it('tests and preserves the stored web search key when the submitted key is blank', async () => {
    await repository.saveWebSearchKey('sk-search-secret')
    const previous = await repository.getSnapshot()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-11T12:00:00.000Z'))
    try {
      const response = await request('/settings/web-search', 'PUT', {
        apiKey: '   ',
      })

      expect(response.status).toBe(200)
      expect(webSearchTester).toHaveBeenCalledWith('sk-search-secret')
      const body = await response.json()
      expect(body).toMatchObject({
        webSearch: {
          apiKeyConfigured: true,
          status: 'connected',
          lastTestedAt: '2026-12-11T12:00:00.000Z',
        },
      })
      expect(body.webSearch).not.toHaveProperty('lastError')
      expect(JSON.stringify(body)).not.toContain('sk-search-secret')
      expect((await repository.getSnapshot()).webSearch).toEqual(body.webSearch)
      expect(await repository.getWebSearchApiKey()).toBe('sk-search-secret')
      expect(previous.webSearch.lastTestedAt).not.toBe(
        body.webSearch.lastTestedAt,
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('returns 502 and preserves the stored web search key when its blank retest fails', async () => {
    await repository.saveWebSearchKey('sk-search-secret')
    const previous = await repository.getSnapshot()
    webSearchTester.mockRejectedValue(new Error('Search unauthorized'))
    const save = vi.spyOn(repository, 'saveWebSearchKey')

    const response = await request('/settings/web-search', 'PUT', {
      apiKey: '',
    })

    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({ error: 'Search unauthorized' })
    expect(save).not.toHaveBeenCalled()
    expect((await repository.getSnapshot()).webSearch).toEqual(
      previous.webSearch,
    )
    expect(await repository.getWebSearchApiKey()).toBe('sk-search-secret')
  })

  it('returns 502 and does not save a failing web search key', async () => {
    webSearchTester.mockRejectedValue(new Error('Search unauthorized'))
    const save = vi.spyOn(repository, 'saveWebSearchKey')

    const response = await request('/settings/web-search', 'PUT', {
      apiKey: 'sk-invalid',
    })

    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({ error: 'Search unauthorized' })
    expect(save).not.toHaveBeenCalled()
    expect(await repository.isEmpty()).toBe(true)
  })

  it('returns 409 when deleting the default model', async () => {
    const snapshot = await repository.createModels(modelInput)
    const id = snapshot.models[0]!.id
    await repository.saveConversationDefaults({ modelEntryId: id })

    const response = await request(`/settings/models/${id}`, 'DELETE')

    expect(response.status).toBe(409)
    expect((await repository.getSnapshot()).models).toHaveLength(1)
  })

  it('deletes a non-default model', async () => {
    const snapshot = await repository.createModels({
      ...modelInput,
      models: [{ modelId: 'deepseek-chat' }, { modelId: 'deepseek-reasoner' }],
    })

    const response = await request(
      `/settings/models/${snapshot.models[1]!.id}`,
      'DELETE',
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      models: [{ modelId: 'deepseek-chat' }],
    })
  })

  it('rejects an unsupported context usage tier with 400', async () => {
    const snapshot = await repository.createModels(modelInput)

    const response = await request('/settings/conversation-defaults', 'PUT', {
      modelEntryId: snapshot.models[0]!.id,
      contextUsageLimit: 300_000,
    })

    expect(response.status).toBe(400)
    expect(
      (await repository.getSnapshot()).conversationDefaults.modelEntryId,
    ).toBeNull()
  })

  it('saves conversation defaults for custom models without reasoning', async () => {
    const snapshot = await repository.createModels(modelInput)
    const id = snapshot.models[0]!.id

    const response = await request('/settings/conversation-defaults', 'PUT', {
      modelEntryId: id,
      reasoningLevel: 'off',
      contextUsageLimit: null,
    })

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      conversationDefaults: {
        modelEntryId: id,
        reasoningLevel: 'off',
        contextUsageLimit: null,
      },
    })
  })

  it.each([
    ['/settings/models', 'POST', { models: [] }],
    ['/settings/models', 'POST', { ...modelInput, models: [{ modelId: '' }] }],
    ['/settings/web-search', 'PUT', { apiKey: '   ' }],
    ['/settings/conversation-defaults', 'PUT', { modelEntryId: 'missing' }],
    ['/settings/models/missing', 'PUT', { displayName: 'No' }],
    ['/settings/models/missing', 'DELETE', undefined],
  ])('returns 400 for invalid input %s %s', async (path, method, body) => {
    const response = await request(path, method, body)

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: expect.any(String) })
  })

  it('returns 500 for an unexpected repository failure', async () => {
    vi.spyOn(repository, 'getSnapshot').mockRejectedValue(
      new Error('database unavailable'),
    )

    const response = await request('/settings')

    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'Internal server error' })
  })

  it('returns 500 when a model write fails unexpectedly', async () => {
    vi.spyOn(repository, 'createModels').mockRejectedValue(
      new Error('database unavailable'),
    )

    const response = await request('/settings/models', 'POST', modelInput)

    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'Internal server error' })
  })

  it('returns 400 for malformed JSON', async () => {
    const response = await app.request('/settings/web-search', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: '{',
    })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'Invalid JSON body' })
  })
})
