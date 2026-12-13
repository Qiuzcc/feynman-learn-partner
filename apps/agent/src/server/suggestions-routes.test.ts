import { Hono } from 'hono'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { SettingsService } from './settings-service'
import type { ConversationRuntimeConfig } from './settings-types'
import {
  createSuggestionRoutes,
  type SuggestionMemory,
} from './suggestions-routes'
import type { generateWelcomeSuggestions } from './suggestions-service'

type GenerateWelcomeSuggestions = typeof generateWelcomeSuggestions

const RESOURCE_ID = 'resource-a'
const THREAD_ID = 'thread-a'
const defaultConfig: ConversationRuntimeConfig = {
  modelEntryId: 'default-model',
  connectionId: 'default-connection',
  providerId: 'openai',
  providerName: 'OpenAI',
  baseUrl: 'https://api.openai.com/v1',
  modelId: 'gpt-4o-mini',
  reasoningLevel: 'standard',
  contextUsageLimit: 200_000,
}
const threadConfig: ConversationRuntimeConfig = {
  ...defaultConfig,
  modelEntryId: 'thread-model',
  connectionId: 'thread-connection',
  modelId: 'thread-model-id',
}

function makeMemory(
  overrides: Partial<SuggestionMemory> = {},
): SuggestionMemory {
  return {
    getThreadById: vi.fn(async () => ({
      id: THREAD_ID,
      resourceId: RESOURCE_ID,
      title: 'New conversation',
      metadata: { runtimeConfig: threadConfig },
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    })),
    getWorkingMemory: vi.fn(
      async () => '# User Profile\n- Goals: Learn TypeScript',
    ),
    recall: vi.fn(async () => ({ messages: [], hasMore: false })),
    ...overrides,
  } as unknown as SuggestionMemory
}

function makeSettings(): SettingsService {
  return {
    getConversationRuntimeConfig: vi.fn(async () => defaultConfig),
    getConnectionApiKey: vi.fn(async (connectionId: string) =>
      connectionId === 'missing-key' ? null : `key:${connectionId}`,
    ),
  } as unknown as SettingsService
}

function createApp(options: {
  memory?: SuggestionMemory
  settings?: SettingsService
  generate?: GenerateWelcomeSuggestions
}) {
  const app = new Hono()
  const memory = options.memory ?? makeMemory()
  const settings = options.settings ?? makeSettings()
  const generate =
    options.generate ??
    vi.fn<GenerateWelcomeSuggestions>(async () => ['One', 'Two', 'Three'])
  for (const route of createSuggestionRoutes({
    getMemory: async () => memory,
    getSettings: settings,
    generate,
  })) {
    if (!('handler' in route)) throw new Error('Expected a Hono route handler')
    app.on([route.method], route.path, route.handler)
  }
  return { app, memory, settings, generate }
}

function post(body: unknown) {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }
}

beforeEach(() => {
  vi.restoreAllMocks()
})

describe('suggestion routes', () => {
  it('generates draft suggestions from default config and resource working memory', async () => {
    const { app, memory, generate } = createApp({})

    const response = await app.request(
      '/suggestions/welcome',
      post({ resourceId: RESOURCE_ID }),
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      suggestions: ['One', 'Two', 'Three'],
    })
    expect(memory.getWorkingMemory).toHaveBeenCalledWith({
      threadId: 'welcome-suggestions',
      resourceId: RESOURCE_ID,
    })
    expect(generate).toHaveBeenCalledWith({
      runtimeConfig: defaultConfig,
      apiKey: 'key:default-connection',
      workingMemory: '# User Profile\n- Goals: Learn TypeScript',
      signal: expect.any(AbortSignal),
    })
    expect(memory.recall).not.toHaveBeenCalled()
  })

  it('uses an owned thread runtime config and passes null working memory through', async () => {
    const memory = makeMemory({ getWorkingMemory: vi.fn(async () => null) })
    const { app, generate } = createApp({ memory })

    const response = await app.request(
      '/suggestions/welcome',
      post({ resourceId: RESOURCE_ID, threadId: THREAD_ID }),
    )

    expect(response.status).toBe(200)
    expect(generate).toHaveBeenCalledWith({
      runtimeConfig: threadConfig,
      apiKey: 'key:thread-connection',
      workingMemory: null,
      signal: expect.any(AbortSignal),
    })
  })

  it('rejects a request without resourceId', async () => {
    const { app, generate } = createApp({})

    const response = await app.request('/suggestions/welcome', post({}))

    expect(response.status).toBe(400)
    expect(generate).not.toHaveBeenCalled()
  })

  it('rejects a missing thread without generating suggestions', async () => {
    const memory = makeMemory({ getThreadById: vi.fn(async () => null) })
    const { app, generate } = createApp({ memory })

    const response = await app.request(
      '/suggestions/welcome',
      post({ resourceId: RESOURCE_ID, threadId: THREAD_ID }),
    )

    expect(response.status).toBe(404)
    expect(generate).not.toHaveBeenCalled()
  })

  it('rejects a thread owned by another resource', async () => {
    const memory = makeMemory({
      getThreadById: vi.fn(async () => ({
        id: THREAD_ID,
        resourceId: 'other-resource',
        title: 'Other',
        metadata: { runtimeConfig: threadConfig },
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
    })
    const { app, generate } = createApp({ memory })

    const response = await app.request(
      '/suggestions/welcome',
      post({ resourceId: RESOURCE_ID, threadId: THREAD_ID }),
    )

    expect(response.status).toBe(404)
    expect(generate).not.toHaveBeenCalled()
  })

  it('returns 409 when the model API key is missing', async () => {
    const settings = makeSettings()
    vi.mocked(settings.getConnectionApiKey).mockResolvedValue(null)
    const { app, generate } = createApp({ settings })

    const response = await app.request(
      '/suggestions/welcome',
      post({ resourceId: RESOURCE_ID }),
    )

    expect(response.status).toBe(409)
    expect(generate).not.toHaveBeenCalled()
  })

  it('returns 500 when generation fails', async () => {
    const generate = vi.fn<GenerateWelcomeSuggestions>(async () => {
      throw new Error('model failed')
    })
    const { app } = createApp({ generate })

    const response = await app.request(
      '/suggestions/welcome',
      post({ resourceId: RESOURCE_ID }),
    )

    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'Internal server error' })
  })
})
