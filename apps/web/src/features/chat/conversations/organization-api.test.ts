import { afterEach, it, expect, vi } from 'vitest'
import { testScope } from '@/test/scope'
import { loadSidebar, getSidebarPage, deleteFolder } from './organization-api'
afterEach(() => {
  vi.unstubAllGlobals()
})
it('falls back only on an absent old endpoint', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response('404 Not Found', { status: 404 }))
    .mockResolvedValueOnce(Response.json({ conversations: [] }))
  vi.stubGlobal('fetch', fetch)
  expect((await loadSidebar(testScope)).mode).toBe('legacy')
  expect(fetch).toHaveBeenCalledTimes(2)
})
it.each([401, 404, 500])('keeps HTTP %i errors visible', async status => {
  const fetch = vi
    .fn()
    .mockResolvedValue(Response.json({ error: 'error' }, { status }))
  vi.stubGlobal('fetch', fetch)
  await expect(loadSidebar({ ...testScope })).rejects.toMatchObject({ status })
  expect(fetch).toHaveBeenCalledTimes(1)
})
it('escapes paths and preserves opaque cursors', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ items: [], nextCursor: null }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetch)
  await getSidebarPage(testScope, { cursor: 'a+b', folderId: 'f' })
  expect(new URL(fetch.mock.calls[0]![0]).searchParams.get('cursor')).toBe(
    'a+b',
  )
  await deleteFolder(testScope, 'a/b')
  expect(fetch.mock.calls[1]![0]).toContain('/folders/a%2Fb')
})
