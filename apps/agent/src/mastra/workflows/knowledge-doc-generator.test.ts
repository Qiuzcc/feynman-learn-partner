import { describe, expect, it, vi } from 'vitest'

import type { ConversationRuntimeConfig } from '../../services/settings/settings-types'
import { createOpenAICompatibleModel } from '../models/model'
import { createKnowledgeDocGenerator } from './knowledge-doc-generator'

const RUNTIME_CONFIG: ConversationRuntimeConfig = {
  modelEntryId: 'model-a',
  connectionId: 'connection-a',
  providerId: 'deepseek',
  providerName: 'DeepSeek',
  baseUrl: 'http://test.local',
  modelId: 'test-model',
  contextUsageLimit: 200_000,
}

function completionResponse(content: string): Response {
  return new Response(
    JSON.stringify({
      id: 'completion-1',
      created: 1,
      model: 'test-model',
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content },
          finish_reason: 'stop',
        },
      ],
      usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 },
    }),
    { headers: { 'content-type': 'application/json' } },
  )
}

function createGenerator() {
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockImplementation(() => Promise.resolve(completionResponse('ok')))
  const createModel = vi.fn((config?: ConversationRuntimeConfig) => {
    if (!config) throw new Error('Missing runtime configuration')
    return {
      model: createOpenAICompatibleModel({
        baseURL: config.baseUrl,
        modelId: config.modelId,
        providerName: config.providerName,
        fetchImpl,
      }),
    }
  })
  return {
    generator: createKnowledgeDocGenerator({ createModel }),
    createModel,
    fetchImpl,
  }
}

describe('createKnowledgeDocGenerator', () => {
  it.each(['generateOutline', 'generateDocument'] as const)(
    '%s sends a non-empty system message using the configured model',
    async method => {
      const { generator, createModel, fetchImpl } = createGenerator()
      const input = {
        transcript: 'test',
        runtimeConfig: RUNTIME_CONFIG,
      }
      if (method === 'generateOutline') {
        await generator.generateOutline(input)
      } else {
        await generator.generateDocument({ ...input, outline: 'test' })
      }

      expect(createModel).toHaveBeenCalledWith(RUNTIME_CONFIG, undefined)
      const [, init] = fetchImpl.mock.calls[0]!
      const request = JSON.parse(String(init?.body))
      expect(request.model).toBe(RUNTIME_CONFIG.modelId)
      expect(request.messages).toContainEqual(
        expect.objectContaining({
          role: 'system',
          content: expect.stringMatching(/\S/),
        }),
      )
    },
  )
})
