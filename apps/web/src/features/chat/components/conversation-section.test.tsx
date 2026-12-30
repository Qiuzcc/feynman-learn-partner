import { useEffect } from 'react'
import { it, vi, expect, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { testScope } from '@/test/scope'
import { useSidebarPages } from '../conversations/use-sidebar-pages'
import { ConversationList } from './conversation-list'
function List() {
  const sidebar = useSidebarPages(testScope)
  const refresh = sidebar.refresh
  useEffect(() => {
    void refresh()
  }, [refresh])
  return (
    <ConversationList
      sidebar={sidebar}
      conversations={[]}
      pending={false}
      selectedId={null}
      onSelect={() => {}}
      onRename={() => true}
      onDelete={() => {}}
    />
  )
}
afterEach(() => {
  vi.unstubAllGlobals()
})
it('fetches only expanded folders and resumes without another first page', async () => {
  const item = (id: string) => ({
    conversation: { id, title: id, updatedAt: '2026-01-01' },
    folderId: 'dir',
    pinnedAt: null,
  })
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        folders: [{ id: 'dir', name: 'Backend', count: 2, totalCount: 2 }],
        pinned: [],
        ungrouped: { items: [], nextCursor: null },
        latestThreadId: 'a',
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ items: [item('a')], nextCursor: '2' }),
    )
    .mockResolvedValueOnce(
      Response.json({ items: [item('b')], nextCursor: null }),
    )
  vi.stubGlobal('fetch', fetch)
  const user = userEvent.setup()
  render(<List />)
  const folder = await screen.findByRole('button', { name: /Backend/ })
  expect(fetch).toHaveBeenCalledTimes(1)
  await user.click(folder)
  await screen.findByRole('button', { name: '打开 a' })
  await user.click(folder)
  await user.click(folder)
  await user.click(await screen.findByRole('button', { name: '加载更多' }))
  await screen.findByRole('button', { name: '打开 b' })
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(new URL(fetch.mock.calls[2]![0]).searchParams.get('cursor')).toBe('2')
})
