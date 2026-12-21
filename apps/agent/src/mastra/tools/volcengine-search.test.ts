import { it, expect, vi } from 'vitest'
import { createVolcengineSearchClient } from './volcengine-search'
import { probeSearch } from '../../services/settings/model-connection-tester'
const fixture = (data: unknown) => {
  const fetchImpl = vi.fn<typeof fetch>(async url =>
    Response.json(
      String(url).endsWith('/fetch')
        ? data
        : {
            Result: {
              WebResults: [
                {
                  Title: 'Source',
                  Url: 'https://example.org',
                  Snippet: 'test',
                },
              ],
            },
          },
    ),
  )
  return {
    client: createVolcengineSearchClient({ apiKey: 'fake', fetchImpl }),
    fetchImpl,
  }
}
it('检索与指定页面解析走独立接口，保留纯文本', async () => {
  const { client, fetchImpl } = fixture({
    Result: { Data: { ContentText: 'example', StatusCode: 200 } },
  })
  expect((await client.search({ query: 'test' })).results[0]?.title).toBe(
    'Source',
  )
  expect((await client.fetchPage({ url: 'https://example.org' })).content).toBe(
    'example',
  )
  expect(fetchImpl.mock.calls.map(c => c[0])).toEqual([
    'https://open.feedcoopapi.com/search_api/web_search',
    'https://open.feedcoopapi.com/search_api/fetch',
  ])
  expect(JSON.parse(String(fetchImpl.mock.calls[1]?.[1]?.body))).toEqual({
    Url: 'https://example.org',
  })
})
it.each([
  { ResponseMetadata: { Error: { Code: 'AccessDenied' } } },
  { Result: { Data: { StatusCode: 403, ContentText: 'denied' } } },
  { Result: { Data: { StatusCode: 200, ContentText: ' ' } } },
])('不把 HTTP 200 当成网页解析成功', async payload => {
  const steps = await probeSearch(
    fixture(payload).client,
    new AbortController().signal,
  )
  expect(steps.search.ok).toBe(true)
  expect(steps.fetch.ok).toBe(false)
})
it('取消不发送后续请求', async () => {
  const { client, fetchImpl } = fixture({})
  await probeSearch(client, AbortSignal.abort())
  expect(fetchImpl).not.toHaveBeenCalled()
})
