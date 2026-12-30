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
