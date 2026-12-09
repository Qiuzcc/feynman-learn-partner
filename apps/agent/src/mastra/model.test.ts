import { generateText } from 'ai'
import { describe, expect, it, vi } from 'vitest'

import {
  createModelFromEnvironment,
  createOpenAICompatibleModel,
} from './model'

function completionResponse(model: string): Response {
  return new Response(
    JSON.stringify({
      id: 'completion-1',
      created: 1,
      model,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: 'Compatible response' },
          finish_reason: 'stop',
        },
      ],
      usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 },
    }),
    { headers: { 'content-type': 'application/json' } },
  )
}

describe('createOpenAICompatibleModel', () => {
  it('sends an authenticated chat completion to an arbitrary compatible base URL', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(completionResponse('vendor-model'))
    const model = createOpenAICompatibleModel({
      baseURL: 'https://vendor.example/v1/',
      modelId: 'vendor-model',
      providerName: 'vendor',
      apiKey: 'vendor-secret',
      fetchImpl,
    })

    const result = await generateText({ model, prompt: 'Hello' })

    expect(result.text).toBe('Compatible response')
    expect(model.provider).toBe('vendor.chat')
    expect(model.modelId).toBe('vendor-model')
    const [url, init] = fetchImpl.mock.calls[0] ?? []
    expect(url).toBe('https://vendor.example/v1/chat/completions')
    expect(new Headers(init?.headers).get('authorization')).toBe(
      'Bearer vendor-secret',
    )
    expect(JSON.parse(String(init?.body))).toMatchObject({
      model: 'vendor-model',
    })
  })

  it('supports a compatible service that does not require an API key', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(completionResponse('local-model'))
    const model = createOpenAICompatibleModel({
      baseURL: 'http://localhost:11434/v1',
      modelId: 'local-model',
      providerName: 'local',
      fetchImpl,
    })

    await generateText({ model, prompt: 'Hello' })

    const init = fetchImpl.mock.calls[0]?.[1]
    expect(new Headers(init?.headers).has('authorization')).toBe(false)
  })
})

describe('createModelFromEnvironment', () => {
  it('uses the configured compatible vendor, model, and optional key', () => {
    const model = createModelFromEnvironment({
      OPENAI_BASE_URL: 'https://vendor.example/v1',
      OPENAI_API_KEY: 'vendor-secret',
      OPENAI_PROVIDER_NAME: 'vendor',
      MODEL_ID: 'vendor-model',
    })

    expect(model.provider).toBe('vendor.chat')
    expect(model.modelId).toBe('vendor-model')
  })

  it('defaults to the OpenAI-compatible endpoint and model id', () => {
    const model = createModelFromEnvironment({})

    expect(model.provider).toBe('openai-compatible.chat')
    expect(model.modelId).toBe('gpt-4o-mini')
  })
})
