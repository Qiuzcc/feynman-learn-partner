import { renderHook, act } from '@testing-library/react'
import { it, expect, vi, afterEach } from 'vitest'
import { testScope } from '@/test/scope'
import { useSidebarPages } from './use-sidebar-pages'
import { useOrganizationActions } from './use-organization-actions'
afterEach(() => {
  vi.unstubAllGlobals()
})
it('moves a pinned conversation once and restores the destination count', async () => {
  const row = {
    conversation: { id: 'a', title: 'hello', updatedAt: '2026-01-01' },
    pinnedAt: '2026-01-01',
    folderId: null,
  }
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        folders: [{ id: 'dir', count: 0, totalCount: 0 }],
        pinned: [row],
        latestThreadId: 'a',
        ungrouped: { items: [], nextCursor: null },
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ ...row, pinnedAt: null, folderId: 'dir' }),
    )
  vi.stubGlobal('fetch', fetch)
  const { result } = renderHook(() => {
    const sidebar = useSidebarPages(testScope)
    return { sidebar, actions: useOrganizationActions(testScope, sidebar) }
  })
  await act(async () => {
    await result.current.sidebar.refresh()
  })
  await act(async () => {
    await Promise.all([
      result.current.actions.move('a', 'dir'),
      result.current.actions.move('a', 'dir'),
    ])
  })
  expect(result.current.sidebar.state.pinnedIds).toEqual([])
  expect(result.current.sidebar.state.folders[0]?.count).toBe(1)
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('reads the new folder after a write even when a previous refresh is pending', async () => {
  const scope = { ...testScope }
  const folder = { id: 'new', name: 'new', count: 0, totalCount: 0 }
  const root = {
    pinned: [],
    folders: [],
    latestThreadId: null,
    ungrouped: { items: [], nextCursor: null },
  }
  const late = Promise.withResolvers<Response>()
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(root))
    .mockReturnValueOnce(late.promise)
    .mockResolvedValueOnce(Response.json(folder))
    .mockResolvedValueOnce(Response.json({ ...root, folders: [folder] }))
  vi.stubGlobal('fetch', fetch)
  const { result } = renderHook(() => {
    const sidebar = useSidebarPages(scope)
    return { sidebar, actions: useOrganizationActions(scope, sidebar) }
  })
  await act(async () => {
    await result.current.sidebar.refresh()
  })
  const stale = result.current.sidebar.refresh().catch(() => null)
  await act(async () => {
    const created = result.current.actions.createFolder('new')
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(4), {
      timeout: 400,
    })
    late.resolve(Response.json(root))
    await Promise.all([stale, created])
  })
  expect(result.current.sidebar.snapshot().folders).toEqual([folder])
})

it('rejects conflicting moves instead of treating the first target as success', async () => {
  const scope = { ...testScope }
  const gate = Promise.withResolvers<Response>()
  const fetch = vi.fn().mockReturnValue(gate.promise)
  vi.stubGlobal('fetch', fetch)
  const { result } = renderHook(() =>
    useOrganizationActions(scope, useSidebarPages(scope)),
  )
  await act(async () => {
    const first = result.current.move('a', 'dir')
    const other = result.current.move('a', 'other')
    gate.resolve(
      Response.json({
        conversation: { id: 'a', updatedAt: '2026-01-01' },
        folderId: 'dir',
        pinnedAt: null,
      }),
    )
    await expect(other).rejects.toThrow()
    await first
  })
  expect(fetch).toHaveBeenCalledOnce()
})

it('keeps the confirmed folder name and live counts if reconciliation fails', async () => {
  const scope = { ...testScope }
  const folder = { id: 'dir', name: 'Old', count: 4, totalCount: 5 }
  const root = {
    pinned: [],
    folders: [folder],
    latestThreadId: null,
    ungrouped: { items: [], nextCursor: null },
  }
  const late = Promise.withResolvers<Response>()
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(root))
    .mockReturnValueOnce(late.promise)
    .mockResolvedValueOnce(
      Response.json({ ...folder, name: 'New', count: 1, totalCount: 1 }),
    )
    .mockRejectedValue(new Error('offline'))
  vi.stubGlobal('fetch', fetch)
  const { result } = renderHook(() => {
    const sidebar = useSidebarPages(scope)
    return { sidebar, actions: useOrganizationActions(scope, sidebar) }
  })
  await act(async () => {
    await result.current.sidebar.refresh()
  })
  const stale = result.current.sidebar.refresh().catch(() => null)
  await act(async () => {
    const { actions } = result.current
    const save = actions.renameFolder('dir', 'New')
    const duplicate = actions.renameFolder('dir', 'New')
    await expect(actions.removeFolder('dir')).rejects.toThrow()
    await Promise.all([save, duplicate])
    late.resolve(Response.json(root))
    await stale
  })
  expect(fetch).toHaveBeenCalledTimes(4)
  expect(result.current.sidebar.snapshot().folders).toEqual([
    { ...folder, name: 'New' },
  ])
})

it('checks the actual row after a lost move response before offering retry', async () => {
  const scope = { ...testScope }
  const row = {
    conversation: { id: 'a', title: 'A', updatedAt: '2026-01-01' },
    pinnedAt: '2026-01-01',
    folderId: 'old',
  }
  const folders = [
    { id: 'old', name: 'Old', totalCount: 1, count: 0 },
    { id: 'dir', name: 'New', totalCount: 0, count: 0 },
  ]
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        pinned: [row],
        folders,
        ungrouped: { items: [], nextCursor: null },
        latestThreadId: 'a',
      }),
    )
    .mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'))
    .mockResolvedValueOnce(
      Response.json({ ...row, pinnedAt: null, folderId: 'dir' }),
    )
  vi.stubGlobal('fetch', fetch)
  const { result } = renderHook(() => {
    const sidebar = useSidebarPages(scope)
    return { sidebar, actions: useOrganizationActions(scope, sidebar) }
  })
  await act(async () => {
    await result.current.sidebar.refresh()
  })
  await act(async () => {
    await result.current.actions.move('a', 'dir')
  })
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(new URL(fetch.mock.calls[2]![0]).pathname).toMatch(
    /\/a\/organization$/,
  )
  expect(result.current.sidebar.snapshot().folders).toEqual([
    { ...folders[0], totalCount: 0 },
    { ...folders[1], totalCount: 1, count: 1 },
  ])
})
