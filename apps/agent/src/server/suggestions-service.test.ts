import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ConversationRuntimeConfig } from './settings-types'

const mocks = vi.hoisted(() => ({
  generateText: vi.fn(),
  createRuntimeModel: vi.fn(),
}))

vi.mock('ai', async importOriginal => ({
  ...(await importOriginal<typeof import('ai')>()),
  generateText: mocks.generateText,
}))

vi.mock('../mastra/model-registry', () => ({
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
    output: { suggestions: ['First prompt', 'Second prompt', 'Third prompt'] },
  })
  mocks.createRuntimeModel.mockReset().mockReturnValue({ modelId: 'runtime-model' })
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

    expect(mocks.createRuntimeModel).toHaveBeenCalledWith(runtimeConfig, 'secret-key')
    const request = mocks.generateText.mock.calls[0]?.[0] as {
      model: unknown
      prompt: string
      abortSignal?: AbortSignal
      output: {
        parseCompleteOutput: (input: { text: string }) => Promise<unknown>
      }
    }
    expect(request.model).toEqual({ modelId: 'runtime-model' })
    expect(request.abortSignal).toBe(signal)
    expect(request.prompt).toContain('Learn TypeScript')

    const parse = request.output.parseCompleteOutput
    await expect(
      parse({ text: JSON.stringify({ suggestions: ['a', 'b', 'c'] }) }),
    ).resolves.toEqual({ suggestions: ['a', 'b', 'c'] })
    await expect(
      parse({ text: JSON.stringify({ suggestions: ['a', 'b'] }) }),
    ).rejects.toThrow()
    await expect(
      parse({ text: JSON.stringify({ suggestions: ['a', '', 'c'] }) }),
    ).rejects.toThrow()
    await expect(
      parse({
        text: JSON.stringify({ suggestions: ['a', 'b'.repeat(121), 'c'] }),
      }),
    ).rejects.toThrow()
  })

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
