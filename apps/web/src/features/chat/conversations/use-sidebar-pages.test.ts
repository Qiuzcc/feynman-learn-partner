import { it, expect, vi, afterEach } from 'vitest'
import { testScope } from '@/test/scope'
import { createSidebarStore } from './sidebar-state'
import type { SidebarRow } from '@/lib/http/rpc-types'
const row = (id: string, folderId: string | null): SidebarRow => ({
  conversation: {
    id,
    title: id,
    titleKind: 'manual',
    modelConfig: null,
    resourceId: 'test',
    contextUsageLimit: 200000,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  },
  folderId,
  pinnedAt: null,
})
afterEach(() => {
  vi.unstubAllGlobals()
})
it('coalesces duplicate requests and discards the page after a move', async () => {
  const deferred = Promise.withResolvers<Response>()
  const fetch = vi
    .fn()
    .mockReturnValueOnce(deferred.promise)
    .mockResolvedValueOnce(
      Response.json({ items: [row('2', 'b')], nextCursor: null }),
    )
  vi.stubGlobal('fetch', fetch)
  const store = createSidebarStore(testScope)
  const pending = store.loadMore('a')
  void store.loadMore('a')
  await store.loadMore('b')
  expect(fetch).toHaveBeenCalledTimes(2)
  store.applyRow(row('1', 'b'))
  deferred.resolve(Response.json({ items: [row('1', 'a')], nextCursor: null }))
  await pending
  expect(store.snapshot().byId.get('1')?.folderId).toBe('b')
  expect(store.snapshot().pages.get('a')?.ids).not.toContain('1')
})
it('keeps the continuation after a failed page and retries', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ items: [row('1', null)], nextCursor: 'cursor' }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 500 }))
    .mockResolvedValueOnce(
      Response.json({ items: [row('2', null)], nextCursor: null }),
    )
  vi.stubGlobal('fetch', fetch)
  const store = createSidebarStore(testScope)
  await store.loadMore(null)
  await store.loadMore(null)
  expect(store.snapshot().pages.get(null)?.nextCursor).toBe('cursor')
  await store.loadMore(null)
  expect(store.snapshot().pages.get(null)?.ids).toEqual(['1', '2'])
})

it('ignores an in-flight continuation when its workspace closes', async () => {
  const controller = new AbortController()
  const deferred = Promise.withResolvers<Response>()
  vi.stubGlobal('fetch', vi.fn().mockReturnValue(deferred.promise))
  const store = createSidebarStore({ ...testScope, signal: controller.signal })
  const pending = store.loadMore('a')
  controller.abort()
  deferred.resolve(Response.json({ items: [row('1', 'a')], nextCursor: null }))
  await pending
  expect(store.snapshot().byId.size).toBe(0)
})

it('keeps independent cursors and retries only the failed folder', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ items: [row('1', 'a')], nextCursor: 'ca' }),
    )
    .mockResolvedValueOnce(
      Response.json({ items: [row('2', 'b')], nextCursor: 'cb' }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 500 }))
    .mockResolvedValueOnce(
      Response.json({ items: [row('3', 'b')], nextCursor: null }),
    )
    .mockResolvedValueOnce(
      Response.json({ items: [row('4', 'a')], nextCursor: null }),
    )
  vi.stubGlobal('fetch', fetch)
  const store = createSidebarStore(testScope)
  await Promise.all([store.loadMore('a'), store.loadMore('b')])
  await store.loadMore('a')
  await store.loadMore('b')
  expect(store.snapshot().pages.get('a')).toMatchObject({
    error: true,
    nextCursor: 'ca',
    ids: ['1'],
  })
  expect(store.snapshot().pages.get('b')).toMatchObject({
    error: false,
    nextCursor: null,
    ids: ['2', '3'],
  })
  await store.loadMore('a')
  expect(store.snapshot().pages.get('a')?.ids).toEqual(['1', '4'])
  expect(fetch).toHaveBeenCalledTimes(5)
})
