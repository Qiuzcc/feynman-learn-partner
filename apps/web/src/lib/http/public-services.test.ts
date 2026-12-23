// @vitest-environment jsdom
import { it, expect, vi, afterEach } from 'vitest'
import { readPublicStatus, startGuest } from './public-services'

afterEach(() => {
  vi.unstubAllGlobals()
})
it('保留限额来源并兼容旧服务', async () => {
  const signal = new AbortController().signal
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(
        Response.json(
          {
            error: 'limit',
            code: 'public_quota_exhausted',
            service: 'model',
            scope: 'global',
          },
          { status: 429 },
        ),
      ),
  )
  expect(await readPublicStatus(signal)).toBeNull()
  await expect(startGuest('chat', signal)).rejects.toMatchObject({
    issue: { service: 'model', scope: 'global' },
  })
})
