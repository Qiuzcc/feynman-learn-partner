import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { SettingsResponse } from '@feynman-learn-partner/contracts'
import { getSettings } from './api'
import { invalidateModelOptions, useModelOptions } from './use-model-options'

vi.mock('./api', () => ({ getSettings: vi.fn() }))

const snapshot: SettingsResponse = {
  models: [
    {
      id: 'connected', connectionId: 'c', providerId: 'openai', providerName: 'OpenAI',
      baseUrl: 'https://example.com', modelId: 'a', reasoningLevels: ['standard'], status: 'connected',
    },
    {
      id: 'error', connectionId: 'c', providerId: 'openai', providerName: 'OpenAI',
      baseUrl: 'https://example.com', modelId: 'b', reasoningLevels: [], status: 'error',
    },
  ],
  connections: [],
  webSearch: { provider: 'deepseek', apiKeyConfigured: false, status: 'untested' },
  conversationDefaults: { modelEntryId: 'connected', reasoningLevel: 'standard', contextUsageLimit: 200_000 },
  providerPresets: [],
}

beforeEach(() => {
  invalidateModelOptions()
  vi.mocked(getSettings).mockReset().mockResolvedValue(snapshot)
})

describe('useModelOptions', () => {
  it('loads connected models once for concurrent consumers', async () => {
    const first = renderHook(() => useModelOptions())
    const second = renderHook(() => useModelOptions())
    await waitFor(() => expect(first.result.current.status).toBe('ready'))
    await waitFor(() => expect(second.result.current.status).toBe('ready'))
    expect(getSettings).toHaveBeenCalledTimes(1)
    expect(first.result.current.models.map(model => model.id)).toEqual(['connected'])
  })

  it('refetches after invalidation', async () => {
    const view = renderHook(() => useModelOptions())
    await waitFor(() => expect(view.result.current.status).toBe('ready'))
    invalidateModelOptions()
    await waitFor(() => expect(getSettings).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(view.result.current.status).toBe('ready'))
  })

  it('can retry after a failure without caching the error', async () => {
    vi.mocked(getSettings).mockRejectedValueOnce(new Error('offline'))
    const view = renderHook(() => useModelOptions())
    await waitFor(() => expect(view.result.current.status).toBe('error'))
    invalidateModelOptions()
    await waitFor(() => expect(view.result.current.status).toBe('ready'))
    expect(getSettings).toHaveBeenCalledTimes(2)
  })
})
