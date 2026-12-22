import { afterEach, describe, expect, it, vi } from 'vitest'

import { ConversationApiError } from '@/lib/http/request'
import { settingsApi } from './api'
import type { ReasoningLevel } from '@feynman-learn-partner/contracts'
import type { SettingsResponse } from '@/lib/http/rpc-types'

const scope = {
  origin: location.origin,
  userId: 'a',
  kind: 'member' as const,
  epoch: 1,
  signal: new AbortController().signal,
}
afterEach(() => {
  vi.unstubAllGlobals()
})

const snapshot: SettingsResponse & { version: number } = {
  version: 1,
  models: [],
  connections: [],
  webSearch: {
    provider: 'deepseek',
    apiKeyConfigured: false,
    status: 'untested',
  },
  workflowModels: { mode: 'follow' },
  conversationDefaults: {
    modelEntryId: null,
    reasoningLevel: 'high',
    contextUsageLimit: null,
  },
  searchSettings: { active: null, providers: [] },
  speechSettings: { active: null, version: 0, providers: [] },
  reusableConnections: [],
  providerPresets: [],
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function fetchReturning(response: Response) {
  const transport = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => response.clone())
  vi.stubGlobal('fetch', transport)
  return transport
}

function requestBody(fetchImpl: ReturnType<typeof fetchReturning>): unknown {
  return JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))
}

describe('settings API client', () => {
  it('gets the settings snapshot and provider presets', async () => {
    const fetchImpl = fetchReturning(jsonResponse(snapshot))

    await expect(settingsApi(scope).getSettings()).resolves.toEqual(snapshot)
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(location.origin + '/settings')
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
        { modelId: 'gpt-5', reasoningLevels: ['high'] as ReasoningLevel[] },
      ],
    }

    await expect(settingsApi(scope).createModels(0, input)).resolves.toEqual(
      snapshot,
    )
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      location.origin + '/settings/models',
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('POST')
    expect(requestBody(fetchImpl)).toEqual(input)
  })

  it('updates a model with PUT and an encoded path id', async () => {
    const fetchImpl = fetchReturning(jsonResponse(snapshot))
    const input = { displayName: 'Primary', contextWindow: 200000 }

    await expect(
      settingsApi(scope).updateModel(0, 'model/a b', input),
    ).resolves.toEqual(snapshot)
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      location.origin + '/settings/models/model%2Fa%20b',
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('PUT')
    expect(requestBody(fetchImpl)).toEqual(input)
  })

  it('deletes a model with DELETE', async () => {
    const fetchImpl = fetchReturning(jsonResponse(snapshot))

    await expect(settingsApi(scope).deleteModel(0, 'model-1')).resolves.toEqual(
      snapshot,
    )
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      location.origin + '/settings/models/model-1',
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('DELETE')
    expect(fetchImpl.mock.calls[0]?.[1]?.body).toBeUndefined()
  })

  it('saves the web search key with PUT', async () => {
    const fetchImpl = fetchReturning(jsonResponse(snapshot))

    await expect(
      settingsApi(scope).saveWebSearch(0, { apiKey: 'search-key' }),
    ).resolves.toEqual(snapshot)
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      location.origin + '/settings/web-search',
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('PUT')
    expect(requestBody(fetchImpl)).toEqual({ apiKey: 'search-key' })
  })

  it('saves conversation defaults with PUT', async () => {
    const fetchImpl = fetchReturning(jsonResponse(snapshot))
    const input = {
      modelEntryId: 'model-1',
      reasoningLevel: 'max' as const,
      contextUsageLimit: 200000 as const,
    }

    await expect(
      settingsApi(scope).saveConversationDefaults(0, input),
    ).resolves.toEqual(snapshot)
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      location.origin + '/settings/conversation-defaults',
    )
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('PUT')
    expect(requestBody(fetchImpl)).toEqual(input)
  })

  it('propagates server errors without exposing the key', async () => {
    fetchReturning(jsonResponse({ error: 'Invalid model configuration' }, 400))

    await expect(
      settingsApi(scope).saveWebSearch(0, { apiKey: 'secret-key' }),
    ).rejects.toMatchObject({
      name: 'ConversationApiError',
      message: 'Invalid model configuration',
      status: 400,
    })
    await expect(
      settingsApi(scope).saveWebSearch(0, { apiKey: 'secret-key' }),
    ).rejects.toBeInstanceOf(ConversationApiError)
  })
})
it('AI 服务按版本提交，422 仍返回逐项报告', async () => {
  const body = {
    settings: snapshot,
    results: [{ service: 'speech', status: 'failed', autoSelected: false }],
  }
  const sent = fetchReturning(jsonResponse(body, 422))
  const result = await settingsApi(scope).connectServices(7, {
    provider: 'bailian',
    speech: true,
    webSearch: false,
    modelIds: [],
    credentials: { shared: { connectionId: 'ref' } },
  })
  expect(result).toEqual(body)
  expect(new Headers(sent.mock.calls[0]![1]?.headers).get('If-Match')).toBe(
    '"7"',
  )
  expect(JSON.stringify(requestBody(sent))).not.toContain('apiKey')
})
