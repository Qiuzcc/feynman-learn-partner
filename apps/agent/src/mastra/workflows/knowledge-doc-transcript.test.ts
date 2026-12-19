import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'

import { buildTranscript, firstHeadingTitle } from './knowledge-doc-transcript'

describe('buildTranscript', () => {
  it('keeps only user and assistant text in order, including inline Markdown', () => {
    const messages: UIMessage[] = [
      { id: 's', role: 'system', parts: [{ type: 'text', text: '内部指令' }] },
      {
        id: 'u',
        role: 'user',
        parts: [
          {
            type: 'file',
            mediaType: 'text/plain',
            url: 'https://attachment.test',
          },
          { type: 'text', text: '问题' },
        ],
      },
      {
        id: 'a',
        role: 'assistant',
        parts: [
          { type: 'reasoning', text: '思考过程' },
          { type: 'text', text: '第一段\n' },
          {
            type: 'tool-web-search',
            toolCallId: 'search',
            state: 'output-available',
            input: { query: '搜索词' },
            output: {
              results: [{ url: 'https://search.test', snippet: '额外的摘要' }],
            },
          },
          { type: 'source-url', sourceId: 'ref', url: 'https://source.test' },
          { type: 'text', text: '[正文链接](https://inline.test)' },
        ],
      },
    ]

    expect(buildTranscript(messages)).toEqual({
      transcript:
        '**用户**：问题\n**助手**：第一段\n[正文链接](https://inline.test)',
      messageCount: 2,
    })
  })

  it('ignores whitespace, tool-only and source-only messages when counting', () => {
    expect(
      buildTranscript([
        { id: 'u', role: 'user', parts: [{ type: 'text', text: '   ' }] },
        {
          id: 'a',
          role: 'assistant',
          parts: [
            {
              type: 'tool-webFetchTool',
              toolCallId: 'fetch',
              state: 'output-available',
              input: { url: 'https://fetch.test' },
              output: { content: '网页全文' },
            },
          ],
        },
        {
          id: 'ref',
          role: 'assistant',
          parts: [
            { type: 'source-url', sourceId: 's', url: 'https://source.test' },
          ],
        },
      ]),
    ).toEqual({ transcript: '', messageCount: 0 })
  })
})

describe('firstHeadingTitle', () => {
  it('returns the first H1 text', () => {
    expect(firstHeadingTitle('# 标题\n## A')).toBe('标题')
  })

  it('skips H2 headings before the H1', () => {
    expect(firstHeadingTitle('## A\n# B')).toBe('B')
  })

  it('returns null without an H1', () => {
    expect(firstHeadingTitle('无标题')).toBeNull()
    expect(firstHeadingTitle('## 只有章节')).toBeNull()
  })

  it('trims surrounding whitespace', () => {
    expect(firstHeadingTitle('#  空格  ')).toBe('空格')
  })
})
