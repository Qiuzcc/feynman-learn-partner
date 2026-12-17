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
  reasoningLevel: 'standard',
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
        workingMemory: '# User Profile\n- Goals: Learn TypeScript',
        signal,
      }),
    ).resolves.toEqual(['First prompt', 'Second prompt', 'Third prompt'])

    expect(mocks.createRuntimeModel).toHaveBeenCalledWith(
      runtimeConfig,
      'secret-key',
    )
    const request = mocks.generateText.mock.calls[0]?.[0] as {
      model: unknown
      prompt: string
      abortSignal?: AbortSignal
    }
    expect(request.model).toEqual({ modelId: 'runtime-model' })
    expect(request.abortSignal).toBe(signal)
    expect(request.prompt).toContain('Learn TypeScript')
    expect(request.prompt).toMatch(/\bjson\b/i)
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

  it('uses a generic prompt when working memory is empty', async () => {
    await generateWelcomeSuggestions({
      runtimeConfig,
      apiKey: 'secret-key',
      workingMemory: null,
    })

    const request = mocks.generateText.mock.calls[0]?.[0] as { prompt: string }
    expect(request.prompt).toContain('(empty)')
  })
})
