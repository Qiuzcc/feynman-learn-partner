import { it, expect, vi } from 'vitest'
import { createBailianSearchClient } from './bailian-search'
import { probeSearch } from '../../services/settings/model-connection-tester'
function setup(failure?: unknown) {
  const fetchImpl = vi.fn<typeof fetch>(async (url, init) => {
    expect(String(url)).toMatch(
      /^https:\/\/ws-test\.cn-beijing\.maas\.aliyuncs\.com\/api\/v1\/mcp\/servers\/(WebSearch|WebFetch)\/tools/,
    )
    const search = String(url).includes('WebSearch')
    const name = search ? 'web_search' : 'web_fetch'
    if (!init?.body)
      return Response.json({
        success: true,
        data: [
          {
            name,
            inputSchema: {
              properties: { [search ? 'query' : 'url']: { type: 'string' } },
            },
          },
        ],
      })
    expect(JSON.parse(String(init.body)).tool_name).toBe(name)
    if (!search && failure) return Response.json(failure)
    return Response.json({
      success: true,
      data: {
        isError: false,
        content: [
          {
            type: 'text',
            text: search
              ? JSON.stringify({
                  results: [{ title: 'test', url: 'https://www.example.com' }],
                })
              : '正文',
          },
        ],
      },
    })
  })
  return {
    client: createBailianSearchClient({
      workspaceId: 'ws-test',
      apiKey: 'fake',
      fetchImpl,
    }),
    fetchImpl,
  }
}
it('分别验证检索、读取，允许缺少评分和日期', async () => {
  const { client } = setup()
  expect(await probeSearch(client, new AbortController().signal)).toEqual({
    search: { ok: true },
    fetch: { ok: true },
  })
})
it.each([
  { success: false },
  { success: true, data: { isError: true } },
  { success: true, data: { content: [] } },
])('拒绝业务错误或空正文', async result => {
  expect(
    (await probeSearch(setup(result).client, new AbortController().signal))
      .fetch.ok,
  ).toBe(false)
})
it('拒绝带认证和本地的页面', async () => {
  const { client, fetchImpl } = setup()
  for (const url of [
    'https://a:b@site.com',
    'http://127.1',
    'http://[::1]',
    'http://10.1.2.3',
    'http://localhost',
  ])
    await expect(client.fetchPage({ url })).rejects.toThrow()
  expect(fetchImpl).not.toHaveBeenCalled()
})
it.each([
  [403, 'permission'],
  [401, 'authentication'],
  [429, 'rate_limit'],
  [200, 'unavailable'],
] as const)('列表状态 %s 只暴露安全码', async (status, errorCode) => {
  const client = createBailianSearchClient({
    workspaceId: 'ws-test',
    apiKey: 'fake',
    fetchImpl: async () =>
      Response.json({ success: true, data: [] }, { status }),
  })
  expect(await probeSearch(client, new AbortController().signal)).toEqual({
    search: { ok: false, errorCode },
    fetch: { ok: false, errorCode: 'skipped' },
  })
})
