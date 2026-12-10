import { describe, expect, it, vi } from 'vitest'

import { createOpenAICompatibleModel } from '../model'
import { createKnowledgeDocGenerator } from './knowledge-doc-generator'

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
    .mockResolvedValue(completionResponse(content))
  const model = createOpenAICompatibleModel({
    baseURL: 'http://test.local',
    modelId: 'test-model',
    fetchImpl,
  })
  return { generator: createKnowledgeDocGenerator({ model }), fetchImpl }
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
    })

    expect(document).toBe('# 标题\n正文')
    const body = requestBody(fetchImpl)
    expect(body).toContain('章节甲')
    expect(body).toContain('问题内容')
    expect(body).toContain('https://example.com/source')
  })

  it('sends the Chinese markdown system instructions to the model', async () => {
    const { generator, fetchImpl } = createGenerator('# 标题')

    await generator.generateOutline({
      threadTitle: '会话标题',
      transcript: '**用户**：问题内容',
      sources: SOURCES,
    })

    expect(requestBody(fetchImpl)).toContain('你是知识提炼专家')
  })
})
