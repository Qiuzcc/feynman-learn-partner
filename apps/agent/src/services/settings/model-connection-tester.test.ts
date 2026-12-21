import { describe, expect, it, vi } from 'vitest'

import {
  testModelConnections,
  testWebSearchConnection,
  type ModelTestInput,
} from './model-connection-tester'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function modelInput(): ModelTestInput {
  return {
    apiKey: 'sk-secret',
    models: [
      { modelId: 'example-model', baseUrl: 'https://api.example.com/v1/' },
    ],
  }
}

describe('testModelConnections', () => {
  it('sends a minimal Chat Completions request without reasoning options', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        choices: [{ message: { role: 'assistant', content: 'pong' } }],
      }),
    )

    await expect(
      testModelConnections(modelInput(), fetchImpl),
    ).resolves.toEqual([{ modelId: 'example-model', success: true }])

    expect(fetchImpl).toHaveBeenCalledWith(
      'https://api.example.com/v1/chat/completions',
      expect.objectContaining({
        method: 'POST',
        headers: {
          Authorization: 'Bearer sk-secret',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'example-model',
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 1,
        }),
      }),
    )
  })

  it('批量接入时拒绝 HTTP 200 中的业务错误、空列表和无效响应', async () => {
    for (const body of [
      { error: { message: 'sk-secret' } },
      { choices: [] },
      null,
    ]) {
      const [result] = await testModelConnections(
        { ...modelInput(), validateCompletion: true },
        async () => jsonResponse(body),
      )
      expect(result?.success).toBe(false)
      expect(JSON.stringify(result)).not.toContain('sk-secret')
    }
  })

  it('returns a displayable 401 error with the API key redacted', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        jsonResponse({ error: { message: 'Invalid key sk-secret' } }, 401),
      )

    const results = await testModelConnections(modelInput(), fetchImpl)

    expect(results).toEqual([
      {
        modelId: 'example-model',
        success: false,
        error: expect.stringContaining('401'),
      },
    ])
    expect(results[0]).toMatchObject({
      error: expect.stringContaining('[redacted]'),
    })
    expect(results[0]).not.toMatchObject({
      error: expect.stringContaining('sk-secret'),
    })
  })

  it('returns one result per model when one fails and another succeeds', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ error: { message: 'Unauthorized' } }, 401),
      )
      .mockResolvedValueOnce(jsonResponse({ choices: [] }))
    const input = modelInput()
    input.models.push({
      modelId: 'second-model',
      baseUrl: 'https://api.example.com/v1',
    })

    await expect(testModelConnections(input, fetchImpl)).resolves.toEqual([
      { modelId: 'example-model', success: false, error: expect.any(String) },
      { modelId: 'second-model', success: true },
    ])
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('redacts the API key from network errors', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error('network failed while using sk-secret'))

    const [result] = await testModelConnections(modelInput(), fetchImpl)

    expect(result?.success).toBe(false)
    expect(result).toMatchObject({
      error: expect.stringContaining('[redacted]'),
    })
    expect(result).not.toMatchObject({
      error: expect.stringContaining('sk-secret'),
    })
  })
})

describe('testWebSearchConnection', () => {
  it('searches DeepSeek with a minimal query', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ results: [] }))

    await expect(
      testWebSearchConnection('sk-secret', fetchImpl),
    ).resolves.toBeUndefined()

    expect(fetchImpl).toHaveBeenCalledWith(
      'https://api.deepseek.com/v1/tools/search',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          query: 'connection test',
          count: 1,
          need_content: false,
        }),
      }),
    )
  })

  it('throws a displayable error with the API key redacted', async () => {
    const failingFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        jsonResponse({ error: { message: 'Invalid key sk-secret' } }, 401),
      )

    await expect(
      testWebSearchConnection('sk-secret', failingFetch),
    ).rejects.not.toThrow('sk-secret')
    await expect(
      testWebSearchConnection('sk-secret', failingFetch),
    ).rejects.toThrow('401')
  })
})
