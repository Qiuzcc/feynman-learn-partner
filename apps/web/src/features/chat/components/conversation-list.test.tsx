import type { Sidebar } from '../conversations/use-sidebar-pages'
import { testScope } from '@/test/scope'
import { createSidebarStore } from '../conversations/sidebar-state'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'

import type { ConversationDTO } from '@/lib/http/rpc-types'
import { ConversationList } from './conversation-list'

// 2026-12-10 10:00 本地时间，分组边界固定。
const NOW = new Date(2026, 11, 10, 10, 0, 0)

function conversation(
  id: string,
  title: string,
  updatedAt: Date,
): ConversationDTO {
  return {
    id,
    resourceId: 'resource-a',
    title,
    titleKind: 'generated',
    contextUsageLimit: 128_000,
    modelConfig: null,
    createdAt: updatedAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
  }
}

const conversations = [
  conversation('thread-a', 'Conversation A', new Date(2026, 11, 10, 9, 0, 0)),
  conversation('thread-b', 'Conversation B', new Date(2026, 11, 9, 20, 0, 0)),
]

function renderConversationList(
  options: {
    deleting?: string
    sidebar?: Sidebar
    items?: ConversationDTO[]
    selectedId?: string | null
    runningThreadIds?: string[]
    onRename?: Mock<
      (threadId: string, title: string) => boolean | Promise<boolean>
    >
  } = {},
) {
  const handlers = {
    onSelect: vi.fn(),
    onRename:
      options.onRename ??
      vi.fn<(threadId: string, title: string) => boolean | Promise<boolean>>(),
    onDelete: vi.fn(),
  }

  const { unmount } = render(
    <ConversationList
      sidebar={options.sidebar}
      conversations={options.items ?? conversations}
      selectedId={
        options.selectedId === undefined ? 'thread-a' : options.selectedId
      }
      isDeleting={id => options.deleting === id}
      runningThreadIds={options.runningThreadIds ?? []}
      now={NOW}
      {...handlers}
    />,
  )

  return { ...handlers, unmount }
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('ConversationList', () => {
  it('hides the scrollbar after scrolling stops', () => {
    vi.useFakeTimers()
    renderConversationList()
    const list = screen.getByRole('navigation')
    expect(list).toHaveAttribute('data-scrolling', 'false')
    fireEvent.scroll(list)
    expect(list).toHaveAttribute('data-scrolling', 'true')
    act(() => {
      vi.advanceTimersByTime(500)
    })
    expect(list).toHaveAttribute('data-scrolling', 'false')
  })

  it('groups conversations by day and hides empty groups', () => {
    const items = [
      conversation('today', 'Today chat', new Date(2026, 11, 10, 9, 0, 0)),
      conversation(
        'yesterday',
        'Yesterday chat',
        new Date(2026, 11, 9, 20, 0, 0),
      ),
      conversation('earlier', 'Earlier chat', new Date(2026, 11, 1, 20, 0, 0)),
    ]

    const { unmount } = renderConversationList({ items })
    expect(screen.getByText('今天')).toBeInTheDocument()
    expect(screen.getByText('昨天')).toBeInTheDocument()
    expect(screen.getByText('更早')).toBeInTheDocument()
    unmount()

    renderConversationList({ items: [items[0]!, items[2]!] })
    expect(screen.queryByText('昨天')).not.toBeInTheDocument()
  })

  it('opens a conversation, renames inline and deletes after confirmation', async () => {
    const user = userEvent.setup()
    const handlers = renderConversationList()

    await user.click(
      screen.getByRole('button', { name: '打开 Conversation B' }),
    )
    expect(handlers.onSelect).toHaveBeenCalledWith('thread-b')

    await user.click(
      screen.getByRole('button', { name: '重命名 Conversation A' }),
    )
    const input = screen.getByRole('textbox', { name: '会话标题' })
    await user.clear(input)
    await user.click(screen.getByRole('button', { name: '保存标题' }))
    expect(handlers.onRename).not.toHaveBeenCalled()

    await user.type(input, 'Renamed conversation')
    await user.click(screen.getByRole('button', { name: '保存标题' }))
    expect(handlers.onRename).toHaveBeenCalledWith(
      'thread-a',
      'Renamed conversation',
    )

    const deleteButton = screen.getByRole('button', {
      name: '删除 Conversation A',
    })
    await user.click(deleteButton)
    expect(handlers.onDelete).not.toHaveBeenCalled()

    await screen.findByRole('alertdialog')
    expect(screen.getByRole('button', { name: '取消' })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(handlers.onDelete).not.toHaveBeenCalled()
    await user.click(deleteButton)
    await user.click(await screen.findByRole('button', { name: '删除' }))
    expect(handlers.onDelete).toHaveBeenCalledWith('thread-a')
  })

  it('blocks keyboard activation only on the deleting row', async () => {
    const { onSelect } = renderConversationList({ deleting: 'thread-a' })
    const button = screen.getByRole('button', { name: '打开 Conversation A' })
    button.focus()
    await userEvent.keyboard('{Enter}')
    expect(onSelect).not.toHaveBeenCalled()

    expect(
      screen.getByRole('button', { name: '打开 Conversation B' }),
    ).toBeEnabled()
    expect(
      screen.getByRole('button', { name: '重命名 Conversation A' }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: '删除 Conversation A' }),
    ).toBeDisabled()
  })

  it('renders an empty list without date groups', () => {
    renderConversationList({ items: [] })
    expect(
      screen
        .getByRole('navigation', { name: '会话列表' })
        .querySelector('section'),
    ).toBeNull()
  })

  it('keeps editing when rename returns false', async () => {
    const onRename = vi.fn().mockResolvedValue(false)
    const user = userEvent.setup()
    renderConversationList({ onRename })

    await user.click(
      screen.getByRole('button', { name: '重命名 Conversation A' }),
    )
    const input = screen.getByRole('textbox', { name: '会话标题' })
    await user.clear(input)
    await user.type(input, 'Renamed conversation')
    await user.click(screen.getByRole('button', { name: '保存标题' }))

    expect(onRename).toHaveBeenCalledWith('thread-a', 'Renamed conversation')
    expect(
      screen.getByRole('textbox', { name: '会话标题' }),
    ).toBeInTheDocument()
  })

  it('shows the running icon to the left of a background conversation title', () => {
    renderConversationList({ runningThreadIds: ['thread-b'] })

    const button = screen.getByRole('button', { name: '打开 Conversation B' })
    const icon = screen.getByRole('img', { name: '运行中' })
    expect(icon.nextElementSibling).toBe(button)
    expect(button).toHaveAccessibleName('打开 Conversation B')
    expect(screen.queryByRole('img', { name: '运行中' })).toBeInTheDocument()
  })

  it('does not show the icon for an idle conversation', () => {
    renderConversationList()
    expect(
      screen.queryByRole('img', { name: '运行中' }),
    ).not.toBeInTheDocument()
  })

  it('keeps the icon and editing actions separate', async () => {
    const user = userEvent.setup()
    renderConversationList({ runningThreadIds: ['thread-a'] })

    await user.click(
      screen.getByRole('button', { name: '重命名 Conversation A' }),
    )

    expect(screen.getByRole('img', { name: '运行中' })).toBeInTheDocument()
    expect(
      screen.getByRole('textbox', { name: '会话标题' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '保存标题' })).toBeInTheDocument()
  })
})

it('offers retry when the first snapshot failed but the linked chat loaded', async () => {
  const store = createSidebarStore(testScope)
  const refresh = vi.fn().mockResolvedValue(null)
  renderConversationList({
    sidebar: { ...store, refresh, state: { ...store.snapshot(), error: true } },
  })
  await userEvent.click(
    screen.getByRole('button', { name: '侧栏加载失败，重试' }),
  )
  expect(refresh).toHaveBeenCalledOnce()
  expect(screen.queryByRole('button', { name: '新建文件夹' })).toBeNull()
})

it('skips unchanged titles and keeps a different editor open after a late save', async () => {
  const user = userEvent.setup()
  const done = Promise.withResolvers<boolean>()
  const onRename = vi.fn(() => done.promise)
  renderConversationList({ onRename })
  const edit = (id: string) =>
    user.click(
      screen.getByRole('button', { name: '重命名 Conversation ' + id }),
    )
  await edit('A')
  await user.keyboard('{End} {Enter}')
  expect(onRename).not.toHaveBeenCalled()
  await edit('A')
  await user.keyboard('new{Enter}')
  await edit('B')
  await act(async () => done.resolve(true))
  expect(screen.getByLabelText('会话标题')).toHaveValue('Conversation B')
})
