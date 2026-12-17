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

function createGenerator(content: string) {
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockImplementation(() => Promise.resolve(completionResponse(content)))
  const createModel = vi.fn((config: ConversationRuntimeConfig) =>
    createOpenAICompatibleModel({
      baseURL: config.baseUrl,
      modelId: config.modelId,
      providerName: config.providerName,
      fetchImpl,
    }),
  )
  return {
    generator: createKnowledgeDocGenerator({ createModel }),
    createModel,
    fetchImpl,
  }
}

function requestBody(
  fetchImpl: ReturnType<typeof vi.fn<typeof fetch>>,
): string {
  const [, init] = fetchImpl.mock.calls[0] ?? []
  return String(init?.body)
}

const SOURCES = [{ title: '来源', url: 'https://example.com/source' }]

describe('createKnowledgeDocGenerator', () => {
  it('generateOutline returns model markdown and prompts with transcript and title', async () => {
    const { generator, fetchImpl } = createGenerator('# 标题\n## 章节')

    const outline = await generator.generateOutline({
      threadTitle: '会话标题',
      transcript: '**用户**：问题内容',
      sources: SOURCES,
      runtimeConfig: RUNTIME_CONFIG,
    })

    expect(outline).toBe('# 标题\n## 章节')
    const body = requestBody(fetchImpl)
    expect(body).toContain('问题内容')
    expect(body).toContain('会话标题')
    expect(body).toContain('https://example.com/source')
  })

  it('generateDocument prompts with outline and transcript', async () => {
    const { generator, fetchImpl } = createGenerator('# 标题\n正文')

    const document = await generator.generateDocument({
      transcript: '**用户**：问题内容',
      sources: SOURCES,
      outline: '# 标题\n## 章节甲',
      runtimeConfig: RUNTIME_CONFIG,
    })

    expect(document).toBe('# 标题\n正文')
    const body = requestBody(fetchImpl)
    expect(body).toContain('章节甲')
    expect(body).toContain('问题内容')
    expect(body).toContain('https://example.com/source')
  })

  it('creates each generator Agent from the supplied runtime config', async () => {
    const { generator, createModel } = createGenerator('# 标题')

    await generator.generateOutline({
      threadTitle: '会话标题',
      transcript: '**用户**：问题内容',
      sources: SOURCES,
      runtimeConfig: RUNTIME_CONFIG,
    })
    await generator.generateDocument({
      transcript: '**用户**：问题内容',
      sources: SOURCES,
      outline: '# 标题',
      runtimeConfig: RUNTIME_CONFIG,
    })

    expect(createModel).toHaveBeenCalledTimes(2)
    expect(createModel).toHaveBeenNthCalledWith(1, RUNTIME_CONFIG)
    expect(createModel).toHaveBeenNthCalledWith(2, RUNTIME_CONFIG)
  })

  it('sends the Chinese markdown system instructions to the model', async () => {
    const { generator, fetchImpl } = createGenerator('# 标题')

    await generator.generateOutline({
      threadTitle: '会话标题',
      transcript: '**用户**：问题内容',
      sources: SOURCES,
      runtimeConfig: RUNTIME_CONFIG,
    })

    expect(requestBody(fetchImpl)).toContain('你是知识提炼专家')
  })
})
