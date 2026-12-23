import { withWorkspaceScope } from '@/test/workspace-scope'
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { SettingsResponse } from '@/lib/http/rpc-types'
import type { Scope } from '@/lib/workspace'
import { ConversationApiError } from '@/lib/http/request'
import {
  invalidateModelOptions,
  useModelOptions,
  useSettingsForm,
} from './use-model-options'

let scope: Scope
const getSettings = vi.fn()
vi.mock('../api', () => ({ settingsApi: () => ({ getSettings }) }))

const snapshot: SettingsResponse = {
  version: 1,
  models: [
    {
      id: 'connected',
      connectionId: 'c',
      providerId: 'openai',
      providerName: 'OpenAI',
      baseUrl: 'https://example.com',
      modelId: 'a',
      reasoningLevels: ['high'],
      status: 'connected',
    },
    {
      id: 'error',
      connectionId: 'c',
      providerId: 'openai',
      providerName: 'OpenAI',
      baseUrl: 'https://example.com',
      modelId: 'b',
      reasoningLevels: [],
      status: 'error',
    },
  ],
  connections: [],
  webSearch: {
    provider: 'deepseek',
    apiKeyConfigured: false,
    status: 'untested',
  },
  workflowModels: { mode: 'follow' },
  conversationDefaults: {
    modelEntryId: 'connected',
    reasoningLevel: 'high',
    contextUsageLimit: 200_000,
  },
  searchSettings: { active: null, providers: [] },
  speechSettings: { active: null, version: 0, providers: [] },
  reusableConnections: [],
  providerPresets: [],
}

beforeEach(() => {
  scope = {
    origin: location.origin,
    userId: 'a',
    kind: 'member' as const,
    epoch: 1,
    signal: new AbortController().signal,
  }
  getSettings.mockReset().mockResolvedValue({ ...snapshot, version: 0 })
})

it('preserves the original error when reporting a settings version conflict', async () => {
  const { result } = renderHook(
    () => useSettingsForm({ ...snapshot, version: 1 }),
    {
      wrapper: withWorkspaceScope(scope),
    },
  )
  const reason = new ConversationApiError('outdated', 409)
  await act(async () => {
    await expect(
      result.current.save(() => Promise.reject(reason)),
    ).rejects.toHaveProperty('cause', reason)
  })
  expect(result.current.conflict).toBe(true)
})

describe('useModelOptions', () => {
  it('loads connected models once for concurrent consumers', async () => {
    const first = renderHook(() => useModelOptions(), {
      wrapper: withWorkspaceScope(() => scope),
    })
    const second = renderHook(() => useModelOptions(), {
      wrapper: withWorkspaceScope(() => scope),
    })
    await waitFor(() => expect(first.result.current.status).toBe('ready'))
    await waitFor(() => expect(second.result.current.status).toBe('ready'))
    expect(getSettings).toHaveBeenCalledTimes(1)
    expect(first.result.current.models.map(model => model.id)).toEqual([
      'connected',
    ])
  })

  it('refetches after invalidation', async () => {
    const view = renderHook(() => useModelOptions(), {
      wrapper: withWorkspaceScope(() => scope),
    })
    await waitFor(() => expect(view.result.current.status).toBe('ready'))
    invalidateModelOptions(scope)
    await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(view.result.current.status).toBe('ready'))
  })

  it('can retry after a failure without caching the error', async () => {
    vi.mocked(getSettings).mockRejectedValueOnce(new Error('offline'))
    const view = renderHook(() => useModelOptions(), {
      wrapper: withWorkspaceScope(() => scope),
    })
    await waitFor(() => expect(view.result.current.status).toBe('error'))
    invalidateModelOptions(scope)
    await waitFor(() => expect(view.result.current.status).toBe('ready'))
    expect(getSettings).toHaveBeenCalledTimes(2)
  })
})
