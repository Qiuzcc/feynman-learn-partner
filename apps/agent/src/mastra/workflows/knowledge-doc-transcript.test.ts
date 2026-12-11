import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'

import { buildTranscript, firstHeadingTitle } from './knowledge-doc-transcript'

type Part = UIMessage['parts'][number]

function message(
  id: string,
  role: 'user' | 'assistant',
  parts: Part[],
): UIMessage {
  return { id, role, parts }
}

function searchPart(output: unknown): Part {
  return {
    type: 'tool-web-search',
    toolCallId: 'call-search',
    state: 'output-available',
    input: { query: 'q' },
    output,
  } as Part
}

function fetchPart(input: unknown, output: unknown): Part {
  return {
    type: 'tool-web-fetch',
    toolCallId: 'call-fetch',
    state: 'output-available',
    input,
    output,
  } as Part
}

describe('buildTranscript', () => {
  it('labels user and assistant text in message order', () => {
    const { transcript, sources } = buildTranscript([
      message('m1', 'user', [{ type: 'text', text: '你好' }]),
      message('m2', 'assistant', [
        { type: 'text', text: '第一段' },
        { type: 'text', text: '第二段' },
      ]),
    ])

    expect(transcript).toBe('**用户**：你好\n**助手**：第一段第二段')
    expect(sources).toEqual([])
  })

  it('extracts web-search results into transcript and sources', () => {
    const { transcript, sources } = buildTranscript([
      message('m1', 'assistant', [
        searchPart({
          results: [
            {
              rerankScore: 1,
              title: 'T',
              url: 'https://a',
              snippet: 'S',
              summary: 'SUM',
              siteName: null,
              siteIcon: null,
              date: null,
              authority: 1,
            },
          ],
        }),
      ]),
    ])

    expect(transcript).toContain('**引用（web-search）**：T https://a')
    expect(transcript).toContain('S')
    expect(sources).toEqual([{ title: 'T', url: 'https://a' }])
  })

  it('extracts web-fetch content with url from input', () => {
    const { transcript, sources } = buildTranscript([
      message('m1', 'assistant', [
        fetchPart(
          { url: 'https://b' },
          { title: 'B', content: 'C', truncated: false, originalLength: 1 },
        ),
      ]),
    ])

    expect(transcript).toContain('**引用（web-fetch）**：B（https://b）')
    expect(transcript).toContain('C')
    expect(sources).toEqual([{ title: 'B', url: 'https://b' }])
  })

  it('extracts sources from Mastra tool aliases produced by toAISdkMessages', () => {
    const { transcript, sources } = buildTranscript([
      message('m1', 'assistant', [
        {
          type: 'tool-webSearchTool',
          toolCallId: 'call-search-alias',
          state: 'output-available',
          input: { query: 'q' },
          output: { results: [{ title: 'T', url: 'https://a', snippet: 'S' }] },
        } as Part,
        {
          type: 'tool-webFetchTool',
          toolCallId: 'call-fetch-alias',
          state: 'output-available',
          input: { url: 'https://b' },
          output: { title: 'B', content: 'C' },
        } as Part,
      ]),
    ])

    expect(transcript).toContain('**引用（web-search）**：T https://a')
    expect(transcript).toContain('**引用（web-fetch）**：B（https://b）')
    expect(sources).toEqual([
      { title: 'T', url: 'https://a' },
      { title: 'B', url: 'https://b' },
    ])
  })

  it('collects source-url parts and dedupes sources by url', () => {
    const { transcript, sources } = buildTranscript([
      message('m1', 'assistant', [
        searchPart({
          results: [{ title: 'T', url: 'https://a', snippet: 'S' }],
        }),
        {
          type: 'source-url',
          sourceId: 's1',
          url: 'https://a',
          title: 'T',
        } as Part,
        { type: 'source-url', sourceId: 's2', url: 'https://c' } as Part,
      ]),
    ])

    expect(sources).toEqual([
      { title: 'T', url: 'https://a' },
      { url: 'https://c' },
    ])
    expect(transcript).not.toContain('source-url')
  })

  it('ignores pending tool parts, error parts and reasoning parts', () => {
    const { transcript, sources } = buildTranscript([
      message('m1', 'assistant', [
        {
          type: 'tool-web-search',
          toolCallId: 'call-pending',
          state: 'input-available',
          input: { query: 'q' },
        } as Part,
        { type: 'reasoning', text: '思考' } as Part,
      ]),
      message('m2', 'user', [{ type: 'text', text: '问题' }]),
    ])

    expect(transcript).toBe('**用户**：问题')
    expect(sources).toEqual([])
  })

  it('skips malformed tool output without throwing', () => {
    const { transcript, sources } = buildTranscript([
      message('m1', 'assistant', [
        searchPart(null),
        searchPart({ results: [{ url: 'https://d' }] }),
        fetchPart({}, { content: 'X' }),
      ]),
    ])

    expect(transcript).toContain('https://d')
    expect(sources).toEqual([{ url: 'https://d' }])
  })

  it('counts messages that contribute content', () => {
    const result = buildTranscript([
      message('u1', 'user', [{ type: 'text', text: '问题' }]),
      message('a1', 'assistant', [{ type: 'text', text: '回答' }]),
      message('a2', 'assistant', [{ type: 'text', text: '   ' }]),
    ])

    expect(result.messageCount).toBe(2)
  })

  it('returns empty result for no messages', () => {
    expect(buildTranscript([])).toEqual({
      transcript: '',
      sources: [],
      messageCount: 0,
    })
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
