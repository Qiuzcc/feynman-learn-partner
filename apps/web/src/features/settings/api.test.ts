import { describe, expect, it, vi } from 'vitest'

import { ConversationApiError } from '@/lib/request'
import {
  createModels,
  deleteModel,
  getSettings,
  saveConversationDefaults,
  saveWebSearch,
  updateModel,
} from './api'
import type { ReasoningLevel, SettingsResponse } from '@feynman-learn-partner/contracts'

const snapshot: SettingsResponse = {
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
    contextUsageLimit: null,
  },
  providerPresets: [],
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function fetchReturning(response: Response) {
  return vi.fn<typeof fetch>().mockResolvedValue(response)
}

function requestBody(fetchImpl: ReturnType<typeof fetchReturning>): unknown {
  return JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))
}

describe('settings API client', () => {
  it('gets the settings snapshot and provider presets', async () => {
    const fetchImpl = fetchReturning(jsonResponse(snapshot))

    await expect(getSettings(fetchImpl)).resolves.toEqual(snapshot)
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('http://localhost:4111/settings')
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('GET')
  })

  it('creates models with POST and sends the key only in the request body', async () => {
    const fetchImpl = fetchReturning(jsonResponse(snapshot))
    const input = {
      providerId: 'openai',
      providerName: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'secret-key',
      models: [
        { modelId: 'gpt-5', reasoningLevels: ['standard'] as ReasoningLevel[] },
      ],
    }

    await expect(createModels(input, fetchImpl)).resolves.toEqual(snapshot)
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      'http://localhost:4111/settings/models',
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('POST')
    expect(requestBody(fetchImpl)).toEqual(input)
  })

  it('updates a model with PUT and an encoded path id', async () => {
    const fetchImpl = fetchReturning(jsonResponse(snapshot))
    const input = { displayName: 'Primary', contextWindow: 200000 }

    await expect(updateModel('model/a b', input, fetchImpl)).resolves.toEqual(
      snapshot,
    )
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      'http://localhost:4111/settings/models/model%2Fa%20b',
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('PUT')
    expect(requestBody(fetchImpl)).toEqual(input)
  })

  it('deletes a model with DELETE', async () => {
    const fetchImpl = fetchReturning(jsonResponse(snapshot))

    await expect(deleteModel('model-1', fetchImpl)).resolves.toEqual(snapshot)
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      'http://localhost:4111/settings/models/model-1',
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('DELETE')
    expect(fetchImpl.mock.calls[0]?.[1]?.body).toBeUndefined()
  })

  it('saves the web search key with PUT', async () => {
    const fetchImpl = fetchReturning(jsonResponse(snapshot))

    await expect(
      saveWebSearch({ apiKey: 'search-key' }, fetchImpl),
    ).resolves.toEqual(snapshot)
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      'http://localhost:4111/settings/web-search',
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('PUT')
    expect(requestBody(fetchImpl)).toEqual({ apiKey: 'search-key' })
  })

  it('saves conversation defaults with PUT', async () => {
    const fetchImpl = fetchReturning(jsonResponse(snapshot))
    const input = {
      modelEntryId: 'model-1',
      reasoningLevel: 'deep' as const,
      contextUsageLimit: 200000,
    }

    await expect(saveConversationDefaults(input, fetchImpl)).resolves.toEqual(
      snapshot,
    )
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      'http://localhost:4111/settings/conversation-defaults',
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('PUT')
    expect(requestBody(fetchImpl)).toEqual(input)
  })

  it('propagates server errors without exposing the key', async () => {
    const fetchImpl = fetchReturning(
      jsonResponse({ error: 'Invalid model configuration' }, 400),
    )

    await expect(
      saveWebSearch({ apiKey: 'secret-key' }, fetchImpl),
    ).rejects.toMatchObject({
      name: 'ConversationApiError',
      message: 'Invalid model configuration',
      status: 400,
    })
    await expect(
      saveWebSearch({ apiKey: 'secret-key' }, fetchImpl),
    ).rejects.toBeInstanceOf(ConversationApiError)
  })
})
