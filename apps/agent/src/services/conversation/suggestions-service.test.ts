import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ConversationRuntimeConfig } from '../settings/settings-types'

const mocks = vi.hoisted(() => ({
  generateText: vi.fn(),
  createRuntimeModel: vi.fn(),
}))

vi.mock('ai', async importOriginal => ({
  ...(await importOriginal<typeof import('ai')>()),
  generateText: mocks.generateText,
}))

vi.mock('../../mastra/models/model-registry', () => ({
  createRuntimeModel: mocks.createRuntimeModel,
}))

import { generateWelcomeSuggestions } from './suggestions-service'

const runtimeConfig: ConversationRuntimeConfig = {
  modelEntryId: 'model-a',
  connectionId: 'connection-a',
  providerId: 'openai',
  providerName: 'OpenAI',
  baseUrl: 'https://api.openai.com/v1',
  modelId: 'gpt-4o-mini',
  reasoningLevel: 'high',
  contextUsageLimit: 200_000,
}

beforeEach(() => {
  mocks.generateText.mockReset().mockResolvedValue({
    text: JSON.stringify({
      suggestions: ['First prompt', 'Second prompt', 'Third prompt'],
    }),
  })
  mocks.createRuntimeModel
    .mockReset()
    .mockReturnValue({ modelId: 'runtime-model' })
})

describe('generateWelcomeSuggestions', () => {
  it('generates three validated suggestions with the runtime model', async () => {
    const signal = new AbortController().signal

    await expect(
      generateWelcomeSuggestions({
        runtimeConfig,
        apiKey: 'secret-key',
        workingMemory: JSON.stringify({ learningTopics: ['TypeScript'] }),
        signal,
      }),
    ).resolves.toEqual(['First prompt', 'Second prompt', 'Third prompt'])

    expect(mocks.createRuntimeModel).toHaveBeenCalledWith(
      runtimeConfig,
      'secret-key',
      undefined,
    )
    const request = mocks.generateText.mock.calls[0]?.[0] as {
      prompt: string
      model: unknown
      abortSignal?: AbortSignal
    }
    expect(request.model).toEqual({ modelId: 'runtime-model' })
    expect(request.abortSignal).toBe(signal)
    expect(request.prompt).toContain('TypeScript')
  })

  it('空对象和缺失的资料生成相同的欢迎建议请求', async () => {
    const prompts = []
    for (const workingMemory of [null, ' { } ']) {
      await generateWelcomeSuggestions({
        runtimeConfig,
        apiKey: 'secret-key',
        workingMemory,
      })
      prompts.push(mocks.generateText.mock.lastCall![0].prompt)
    }
    expect(prompts[1]).toEqual(prompts[0])
  })

  it.each([
    ['First prompt', 'Second prompt'],
    ['First prompt', '', 'Third prompt'],
    ['First prompt', 'b'.repeat(121), 'Third prompt'],
  ])(
    'rejects suggestions that do not match the contract: %j',
    async (...suggestions) => {
      mocks.generateText.mockResolvedValue({
        text: JSON.stringify({ suggestions }),
      })

      await expect(
        generateWelcomeSuggestions({
          runtimeConfig,
          apiKey: 'secret-key',
          workingMemory: null,
        }),
      ).rejects.toThrow()
    },
  )
})
