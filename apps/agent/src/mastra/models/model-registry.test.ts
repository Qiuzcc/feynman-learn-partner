import { generateText, type LanguageModel } from 'ai'
import { RequestContext } from '@mastra/core/request-context'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ConversationRuntimeConfig } from '../../services/settings/settings-types'
import {
  RUNTIME_API_KEY_CONTEXT_KEY,
  RUNTIME_CONFIG_CONTEXT_KEY,
  createRuntimeModel,
  resolveRuntimeModel,
  toMemoryOptions,
  toReasoningProviderOptions,
} from './model-registry'

const RUNTIME_CONFIG: ConversationRuntimeConfig = {
  modelEntryId: 'model-a',
  connectionId: 'connection-a',
  providerId: 'deepseek',
  providerName: 'DeepSeek',
  baseUrl: 'https://api.deepseek.com/v1',
  modelId: 'deepseek-chat',
  reasoningLevel: 'standard',
  contextUsageLimit: 400_000,
}

function completionResponse(): Response {
  return new Response(
    JSON.stringify({
      id: 'completion-1',
      created: 1,
      model: RUNTIME_CONFIG.modelId,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: 'ok' },
          finish_reason: 'stop',
        },
      ],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
    { headers: { 'content-type': 'application/json' } },
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('runtime model registry', () => {
  it('creates an OpenAI-compatible model from the snapshot and current key', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(completionResponse())
    vi.stubGlobal('fetch', fetchImpl)

    const model = createRuntimeModel(RUNTIME_CONFIG, 'current-secret')

    expect(model).toMatchObject({
      provider: 'DeepSeek.chat',
      modelId: 'deepseek-chat',
    })
    await generateText({ model: model as LanguageModel, prompt: 'hello' })
    const [url, init] = fetchImpl.mock.calls[0] ?? []
    expect(url).toBe('https://api.deepseek.com/v1/chat/completions')
    expect(new Headers(init?.headers).get('authorization')).toBe(
      'Bearer current-secret',
    )
  })

  it('resolves the snapshot and current key from RequestContext', async () => {
    const requestContext = new RequestContext()
    requestContext.set(RUNTIME_CONFIG_CONTEXT_KEY, RUNTIME_CONFIG)
    requestContext.set(RUNTIME_API_KEY_CONTEXT_KEY, 'current-secret')

    const model = await resolveRuntimeModel({ requestContext })

    expect(model).toMatchObject({
      provider: 'DeepSeek.chat',
      modelId: 'deepseek-chat',
    })
  })

  it('rejects resolution when the runtime snapshot is missing', async () => {
    const requestContext = new RequestContext()
    requestContext.set(RUNTIME_API_KEY_CONTEXT_KEY, 'current-secret')

    await expect(resolveRuntimeModel({ requestContext })).rejects.toThrow(
      /runtime config/i,
    )
  })

  it('rejects resolution when the current API key is missing', async () => {
    const requestContext = new RequestContext()
    requestContext.set(RUNTIME_CONFIG_CONTEXT_KEY, RUNTIME_CONFIG)

    await expect(resolveRuntimeModel({ requestContext })).rejects.toThrow(
      /api key/i,
    )
  })
})

describe('reasoning provider options', () => {
  it.each([
    ['off', undefined],
    ['standard', { openaiCompatible: { reasoningEffort: 'medium' } }],
    ['deep', { openaiCompatible: { reasoningEffort: 'high' } }],
  ] as const)(
    'maps provider reasoning %s to %j',
    (reasoningLevel, expected) => {
      expect(
        toReasoningProviderOptions({ ...RUNTIME_CONFIG, reasoningLevel }),
      ).toEqual(expected)
    },
  )

  it('omits reasoning options for custom models', () => {
    const { reasoningLevel: _reasoningLevel, ...customConfig } = RUNTIME_CONFIG
    expect(
      toReasoningProviderOptions({
        ...customConfig,
        providerId: 'custom',
      }),
    ).toBeUndefined()
  })

  it.each(['standard', 'deep'] as const)(
    'omits reasoning options for custom models even with a historical %s level',
    reasoningLevel => {
      expect(
        toReasoningProviderOptions({
          ...RUNTIME_CONFIG,
          providerId: 'custom',
          reasoningLevel,
        }),
      ).toBeUndefined()
    },
  )
})

describe('memory options', () => {
  it('reserves twenty percent of the snapshotted context limit for safety', () => {
    expect(toMemoryOptions(RUNTIME_CONFIG)).toEqual({
      observationalMemory: { messageTokens: 320_000 },
    })
  })

  it('floors the safety-adjusted observation threshold', () => {
    expect(
      toMemoryOptions({ ...RUNTIME_CONFIG, contextUsageLimit: 200_001 }),
    ).toEqual({
      observationalMemory: { messageTokens: 160_000 },
    })
  })

  it('does not override the memory threshold when the snapshot has no limit', () => {
    expect(
      toMemoryOptions({ ...RUNTIME_CONFIG, contextUsageLimit: null }),
    ).toEqual({})
  })
})
