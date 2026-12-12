import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { SettingsRepository } from '../../server/settings-repository'
import { createDeepSeekClient } from './deepseek-client'
import { createWebFetchTool, truncateMarkdown } from './web-fetch'
import { createWebSearchTool } from './web-search'

const webSearchTool = createWebSearchTool({ getApiKey: async () => API_KEY })
const webFetchTool = createWebFetchTool({ getApiKey: async () => API_KEY })

const API_KEY = 'deepseek-test-key'
const SEARCH_RESULT = {
  rerank_score: 2.4,
  title: 'DeepSeek V4 model released',
  url: 'https://example.com/deepseek-v4',
  snippet: 'DeepSeek V4 is now available.',
  summary: 'The release adds tool calling and long-context support.',
  content: '',
  site_name: 'Example News',
  site_icon: 'https://example.com/favicon.ico',
  date: '2026-06-01T00:00:00+00:00',
  authority: 3,
}

const mappedSearchResult = {
  rerankScore: 2.4,
  title: 'DeepSeek V4 model released',
  url: 'https://example.com/deepseek-v4',
  snippet: 'DeepSeek V4 is now available.',
  summary: 'The release adds tool calling and long-context support.',
  siteName: 'Example News',
  siteIcon: 'https://example.com/favicon.ico',
  date: '2026-06-01T00:00:00+00:00',
  authority: 3,
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function client(fetchImpl: typeof fetch, timeoutMs = 1_000) {
  return createDeepSeekClient({
    apiKey: API_KEY,
    fetchImpl,
    retryDelayMs: 0,
    timeoutMs,
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  delete process.env.DEEPSEEK_API_KEY
})

describe('DeepSeek Search API', () => {
  it('sends the documented request and maps every result field', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ results: [SEARCH_RESULT] }))

    const result = await client(fetchImpl).search({
      query: 'DeepSeek V4 release',
    })

    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, init] = fetchImpl.mock.calls[0] ?? []
    expect(url).toBe('https://api.deepseek.com/v1/tools/search')
    expect(init?.method).toBe('POST')
    expect(init?.headers).toEqual({
      Authorization: `Bearer ${API_KEY}`,
      'Content-Type': 'application/json',
    })
    expect(JSON.parse(String(init?.body))).toEqual({
      query: 'DeepSeek V4 release',
      count: 5,
      need_content: false,
    })
    expect(result).toEqual({ results: [mappedSearchResult] })
  })

  it('preserves explicit count, original question, and query operators', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ results: [] }))

    await client(fetchImpl).search({
      query:
        'DeepSeek site:github.com OR site:huggingface.co lang:en after:2025',
      count: 12,
      oriQuestion: 'DeepSeek 最近发布了什么？',
    })

    const init = fetchImpl.mock.calls[0]?.[1]
    expect(JSON.parse(String(init?.body))).toEqual({
      query:
        'DeepSeek site:github.com OR site:huggingface.co lang:en after:2025',
      count: 12,
      ori_question: 'DeepSeek 最近发布了什么？',
      need_content: false,
    })
  })

  it('maps a result when DeepSeek omits content for need_content false', async () => {
    const { content: _content, ...resultWithoutContent } = SEARCH_RESULT
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ results: [resultWithoutContent] }))

    await expect(
      client(fetchImpl).search({ query: 'no content' }),
    ).resolves.toEqual({
      results: [mappedSearchResult],
    })
  })

  it('returns an empty result list without inventing results', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ results: [] }))

    await expect(
      client(fetchImpl).search({ query: 'no matches' }),
    ).resolves.toEqual({
      results: [],
    })
  })
})

describe('DeepSeek Fetch API', () => {
  it('sends the URL and maps the Markdown page', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        title: 'Example article',
        content: '# Article\n\nBody.',
      }),
    )

    const result = await client(fetchImpl).fetchPage({
      url: 'https://example.com/article',
    })

    const [url, init] = fetchImpl.mock.calls[0] ?? []
    expect(url).toBe('https://api.deepseek.com/v1/tools/fetch')
    expect(init?.headers).toEqual({
      Authorization: `Bearer ${API_KEY}`,
      'Content-Type': 'application/json',
    })
    expect(JSON.parse(String(init?.body))).toEqual({
      url: 'https://example.com/article',
    })
    expect(result).toEqual({
      title: 'Example article',
      content: '# Article\n\nBody.',
    })
  })
})

describe('tool input validation', () => {
  it.each([
    ['empty query', { query: '' }],
    ['whitespace query', { query: '   ' }],
    ['query over 128 code points', { query: 'a'.repeat(129) }],
    ['count below one', { query: 'valid', count: 0 }],
    ['count above fifty', { query: 'valid', count: 51 }],
    ['fractional count', { query: 'valid', count: 1.5 }],
    [
      'original question over 128 code points',
      { query: 'valid', oriQuestion: 'a'.repeat(129) },
    ],
  ])('rejects %s before network access', async (_name, input) => {
    const fetchImpl = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', fetchImpl)
    process.env.DEEPSEEK_API_KEY = API_KEY

    const result = await webSearchTool.execute?.(input)

    expect(result).toMatchObject({ error: true })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it.each([
    ['non-HTTP protocol', 'file:///etc/passwd'],
    ['missing host', 'https://'],
    ['credential-bearing URL', 'https://user:password@example.com/article'],
    ['URL over 8192 characters', `https://example.com/${'a'.repeat(8192)}`],
  ])('rejects %s before network access', async (_name, url) => {
    const fetchImpl = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', fetchImpl)
    process.env.DEEPSEEK_API_KEY = API_KEY

    const result = await webFetchTool.execute?.({ url })

    expect(result).toMatchObject({ error: true })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('counts Unicode code points rather than UTF-16 units', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ results: [] }))
    vi.stubGlobal('fetch', fetchImpl)
    process.env.DEEPSEEK_API_KEY = API_KEY

    const result = await webSearchTool.execute?.({ query: '😀'.repeat(128) })

    expect(result).toEqual({ results: [] })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
})

describe('retry and failure behavior', () => {
  it.each([408, 429, 500, 503])(
    'retries HTTP %s at most twice',
    async status => {
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          jsonResponse(
            {
              error: {
                message: 'temporary',
                type: 'api_error',
                param: null,
                code: 'temporary',
              },
            },
            status,
          ),
        )
        .mockResolvedValueOnce(
          jsonResponse(
            {
              error: {
                message: 'temporary',
                type: 'api_error',
                param: null,
                code: 'temporary',
              },
            },
            status,
          ),
        )
        .mockResolvedValueOnce(jsonResponse({ results: [SEARCH_RESULT] }))

      await expect(
        client(fetchImpl).search({ query: 'retry' }),
      ).resolves.toEqual({
        results: [mappedSearchResult],
      })
      expect(fetchImpl).toHaveBeenCalledTimes(3)
    },
  )

  it.each([400, 401, 402, 403, 404])('does not retry HTTP %s', async status => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(
        {
          error: {
            message: 'request rejected',
            type: 'invalid_request_error',
            param: null,
            code: 'invalid_request_error',
          },
        },
        status,
      ),
    )

    await expect(
      client(fetchImpl).search({ query: 'no retry' }),
    ).rejects.toThrow(`DeepSeek request failed (${status}): request rejected`)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['malformed JSON', new Response('{not-json', { status: 200 })],
    [
      'HTML body',
      new Response('<html>error</html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      }),
    ],
    ['invalid success schema', jsonResponse({ results: [{ title: 42 }] })],
  ])('rejects %s without retrying', async (_name, response) => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(response)

    await expect(
      client(fetchImpl).search({ query: 'invalid response' }),
    ).rejects.toThrow(/DeepSeek returned an invalid response/)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('accepts an error envelope with only the documented message', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        jsonResponse({ error: { message: 'quota exhausted' } }, 402),
      )

    await expect(
      client(fetchImpl).search({ query: 'partial error' }),
    ).rejects.toThrow('DeepSeek request failed (402): quota exhausted')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('redacts the API key from upstream error messages', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(
        {
          error: {
            message: `token ${API_KEY} was rejected`,
            type: 'authentication_error',
            param: null,
            code: 'invalid_api_key',
          },
        },
        401,
      ),
    )

    const failure = client(fetchImpl).search({ query: 'redaction' })

    await expect(failure).rejects.toThrow('token [redacted] was rejected')
    await expect(failure).rejects.not.toThrow(API_KEY)
  })

  it('aborts a request that exceeds the timeout', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation timed out', 'TimeoutError'))
          })
        }),
    )

    await expect(
      client(fetchImpl, 5).search({ query: 'timeout' }),
    ).rejects.toThrow(/timed out/)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('fails before network access when the server key is missing', async () => {
    const fetchImpl = vi.fn<typeof fetch>()

    await expect(
      createDeepSeekClient({ apiKey: '', fetchImpl, retryDelayMs: 0 }).search({
        query: 'missing key',
      }),
    ).rejects.toThrow('Web search API key is not configured')
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

describe('database-backed web search runtime', () => {
  it.each([undefined, 'different-env-key'])(
    'uses the stored key when the environment key is %s',
    async envKey => {
      const directory = mkdtempSync(join(tmpdir(), 'deepseek-settings-'))
      const repository = new SettingsRepository({
        url: `file:${join(directory, 'settings.db')}`,
      })
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValue(jsonResponse({ results: [] }))
      if (envKey === undefined) delete process.env.DEEPSEEK_API_KEY
      else process.env.DEEPSEEK_API_KEY = envKey
      try {
        await repository.saveWebSearchKey(API_KEY)
        const tool = createWebSearchTool({
          getApiKey: () => repository.getWebSearchApiKey(),
          fetchImpl,
        })
        await expect(
          tool.execute?.({ query: 'database key' }),
        ).resolves.toEqual({ results: [] })
        expect(fetchImpl.mock.calls[0]?.[1]?.headers).toMatchObject({
          Authorization: `Bearer ${API_KEY}`,
        })
      } finally {
        repository.close()
        rmSync(directory, { recursive: true, force: true })
      }
    },
  )
})

describe('Mastra tool outputs', () => {
  it('exposes web-search as a real Mastra tool', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ results: [SEARCH_RESULT] }))
    vi.stubGlobal('fetch', fetchImpl)
    process.env.DEEPSEEK_API_KEY = API_KEY

    const result = await webSearchTool.execute?.({ query: 'DeepSeek V4' })

    expect(webSearchTool.id).toBe('web-search')
    expect(result).toEqual({ results: [mappedSearchResult] })
  })

  it('adds truncation metadata to web-fetch output', async () => {
    const content = '😀'.repeat(50_001)
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ title: 'Large page', content }))
    vi.stubGlobal('fetch', fetchImpl)
    process.env.DEEPSEEK_API_KEY = API_KEY

    const result = await webFetchTool.execute?.({
      url: 'https://example.com/large',
    })

    expect(webFetchTool.id).toBe('web-fetch')
    expect(result).toEqual({
      title: 'Large page',
      content: '😀'.repeat(50_000),
      truncated: true,
      originalLength: 50_001,
    })
  })
})

describe('truncateMarkdown', () => {
  it('leaves content at the limit unchanged', () => {
    const content = '😀'.repeat(50_000)

    expect(truncateMarkdown(content)).toEqual({
      content,
      truncated: false,
      originalLength: 50_000,
    })
  })

  it('counts Unicode code points when truncating', () => {
    expect(truncateMarkdown('a😀b', 2)).toEqual({
      content: 'a😀',
      truncated: true,
      originalLength: 3,
    })
  })
})
