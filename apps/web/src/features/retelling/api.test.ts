import { it, expect, vi, afterEach } from 'vitest'
import { testScope } from '@/test/scope'
import { retellingApi } from './api'
afterEach(() => vi.unstubAllGlobals())
it('报告提交只编码一次路径并携带版本和工作区身份', async () => {
  const fetchImpl = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ id: 'r' }))
  vi.stubGlobal('fetch', fetchImpl)
  await retellingApi(testScope).assess('a/b', 4)
  const [url, init] = fetchImpl.mock.calls[0]
  expect(url).toBe(location.origin + '/retellings/a%2Fb/reports')
  expect(init?.method).toBe('POST')
  expect(new Headers(init?.headers).get('X-Expected-User-Id')).toBe(
    testScope.userId,
  )
  expect(JSON.parse(String(init?.body))).toEqual({ transcriptVersion: 4 })
})
