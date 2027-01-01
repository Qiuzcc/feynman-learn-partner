import { act, renderHook, waitFor } from '@testing-library/react'
import { withWorkspaceScope } from '@/test/workspace-scope'
import { getWorkspaceQueryClient } from '@/lib/workspace-query'
import { useSidebarPages } from './use-sidebar-pages'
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
  const store = createSidebarStore({ ...testScope })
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
  const store = createSidebarStore({ ...testScope })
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
  const store = createSidebarStore({ ...testScope })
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

const root = (id: string, nextCursor: string | null = null) => ({
  folders: [],
  pinned: [],
  latestThreadId: id,
  ungrouped: { items: [row(id, null)], nextCursor },
})
it.each(['paged', 'legacy'])(
  'refreshes visible paged workspaces only (%s)',
  async mode => {
    const scope = { ...testScope }
    const fetch = vi
      .fn()
      .mockImplementation(async () => Response.json(root('new')))
    if (mode === 'legacy')
      fetch
        .mockResolvedValueOnce(new Response('404 Not Found', { status: 404 }))
        .mockResolvedValueOnce(Response.json({ conversations: [] }))
    vi.stubGlobal('fetch', fetch)
    const wrapper = withWorkspaceScope(scope)
    const first = renderHook(() => useSidebarPages(scope), { wrapper })
    const second = renderHook(() => useSidebarPages(scope), { wrapper })
    await act(async () => {
      await Promise.all([
        first.result.current.refresh(),
        second.result.current.refresh(),
      ])
    })
    const count = mode === 'paged' ? 1 : 2
    expect(fetch).toHaveBeenCalledTimes(count)
    await waitFor(() => expect(second.result.current.state.mode).toBe(mode))
    expect(
      getWorkspaceQueryClient(scope).getQueryData(['conversations', 'sidebar']),
    ).toBe(first.result.current.state)
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(fetch).toHaveBeenCalledTimes(count)
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    })
    expect(fetch).toHaveBeenCalledTimes(count + Number(mode === 'paged'))
  },
)
it('restarts once on an invalid cursor and rejects a repeated continuation', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(root('old', 'a')))
    .mockResolvedValueOnce(new Response(null, { status: 400 }))
    .mockResolvedValueOnce(Response.json(root('fresh', 'b').ungrouped))
    .mockResolvedValueOnce(Response.json(root('bad', 'b').ungrouped))
  vi.stubGlobal('fetch', fetch)
  const store = createSidebarStore({ ...testScope })
  await store.refresh()
  await store.loadMore(null)
  expect(store.snapshot().pages.get(null)?.ids).toEqual(['fresh'])
  await store.loadMore(null)
  expect(store.snapshot().pages.get(null)).toMatchObject({
    ids: ['fresh'],
    error: true,
  })
  expect(fetch).toHaveBeenCalledTimes(4)
})

it('stops rebuilding at the visible anchor and defers hidden folders', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(root('a', '1')))
    .mockResolvedValueOnce(Response.json(root('b', '2').ungrouped))
    .mockResolvedValueOnce(Response.json(root('c', null).ungrouped))
    .mockResolvedValueOnce(
      Response.json({ items: [row('d', 'dir')], nextCursor: null }),
    )
    .mockResolvedValueOnce(
      Response.json({ ...root('new', '3'), folders: [{ id: 'dir' }] }),
    )
    .mockResolvedValueOnce(Response.json(root('b', '4').ungrouped))
  vi.stubGlobal('fetch', fetch)
  const store = createSidebarStore({ ...testScope })
  await store.refresh()
  await store.loadMore(null)
  await store.loadMore(null)
  await store.loadMore('dir')
  store.setAnchor(null, 'b')
  await store.refresh()
  await waitFor(() =>
    expect(store.snapshot().pages.get(null)?.ids).toEqual(['new', 'b']),
  )
  expect(store.snapshot().pages.get('dir')?.stale).toBe(true)
  expect(fetch).toHaveBeenCalledTimes(6)
})

it('keeps titles updated during a slow first-page refresh and ignores deleted rows', async () => {
  const late = Promise.withResolvers<Response>()
  const next = Promise.withResolvers<Response>()
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(root('a')))
    .mockReturnValueOnce(late.promise)
    .mockReturnValueOnce(next.promise)
  vi.stubGlobal('fetch', fetch)
  const store = createSidebarStore({ ...testScope })
  await store.refresh()
  const refreshing = store.refresh()
  store.setConversations(list => list.map(c => ({ ...c, title: 'renamed' })))
  late.resolve(Response.json(root('a')))
  await refreshing
  expect(store.snapshot().byId.get('a')?.conversation.title).toBe('renamed')
  const old = store.refresh()
  store.removeRow('a')
  next.resolve(Response.json(root('a')))
  await old
  expect(store.snapshot().byId.has('a')).toBe(false)
  expect(store.snapshot().latestThreadId).toBeNull()
})

it('projects an unpin into an unloaded folder without publishing a fake page', async () => {
  const { projectPins } = await import('./sidebar-projection')
  const store = createSidebarStore({ ...testScope })
  store.applyRow({ ...row('p', 'folder'), pinnedAt: '2026-01-01' })
  const state = store.snapshot()
  const view = projectPins(state, [{ id: 'p', pinned: false }])
  expect(view.pages.get('folder')).toMatchObject({
    ids: ['p'],
    initialized: false,
  })
  expect(state.pages.has('folder')).toBe(false)
  expect(state.pinnedIds).toEqual(['p'])
})

it('removes pinned and unpinned rows once while an older page resolves', async () => {
  const a = { ...row('a', 'dir'), pinnedAt: '2026-01-01' },
    b = row('b', 'dir')
  const slow = Promise.withResolvers<Response>()
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          pinned: [a],
          folders: [{ id: 'dir', totalCount: 2, count: 1 }],
          ungrouped: { items: [], nextCursor: null },
          latestThreadId: 'a',
        }),
      )
      .mockResolvedValueOnce(Response.json({ items: [b], nextCursor: 'older' }))
      .mockReturnValueOnce(slow.promise),
  )
  const store = createSidebarStore({ ...testScope })
  await store.refresh()
  await store.loadMore('dir')
  const load = store.loadMore('dir')
  store.removeRow('a')
  store.removeRow('a')
  expect(store.snapshot().folders[0]).toMatchObject({ totalCount: 1, count: 1 })
  store.removeRow('b')
  slow.resolve(Response.json({ items: [b], nextCursor: null }))
  await load
  expect(store.snapshot().byId.has('b')).toBe(false)
  expect(store.snapshot().folders[0]).toMatchObject({ totalCount: 0, count: 0 })
})

it('makes earlier reconciliation waiters follow the latest snapshot', async () => {
  const slow = Promise.withResolvers<Response>()
  const network = vi
    .fn()
    .mockReturnValueOnce(slow.promise)
    .mockResolvedValueOnce(
      Response.json({
        pinned: [],
        folders: [],
        ungrouped: { items: [row('c', null)], nextCursor: null },
        latestThreadId: 'c',
      }),
    )
  vi.stubGlobal('fetch', network)
  const store = createSidebarStore({ ...testScope })
  const first = store.reconcile().catch(() => null)
  await waitFor(() => expect(network).toHaveBeenCalledTimes(1))
  const second = await store.reconcile()
  expect((await first)?.latestThreadId).toBe('c')
  expect(second.latestThreadId).toBe('c')
  slow.resolve(
    Response.json({
      pinned: [],
      folders: [],
      ungrouped: { items: [], nextCursor: null },
      latestThreadId: 'a',
    }),
  )
})
