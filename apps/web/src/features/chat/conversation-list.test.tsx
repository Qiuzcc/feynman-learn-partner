import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'

import type { ConversationDTO } from '@mastra-demo/contracts'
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
    pending?: boolean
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
      conversations={options.items ?? conversations}
      selectedId={
        options.selectedId === undefined ? 'thread-a' : options.selectedId
      }
      pending={options.pending ?? false}
      runningThreadIds={options.runningThreadIds ?? []}
      now={NOW}
      {...handlers}
    />,
  )

  return { ...handlers, unmount }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ConversationList', () => {
  it('shows the conversation count in the zone title', () => {
    renderConversationList()

    expect(screen.getByText('2')).toBeInTheDocument()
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

  it('keeps the actions reachable and only visible on the selected row', () => {
    renderConversationList()

    const selectedActions = screen.getByRole('button', {
      name: '重命名 Conversation A',
    }).parentElement
    const otherActions = screen.getByRole('button', {
      name: '重命名 Conversation B',
    }).parentElement

    expect(selectedActions?.className).not.toContain('opacity-0')
    expect(otherActions?.className).toContain('opacity-0')
    expect(
      screen.getByRole('button', { name: '删除 Conversation B' }),
    ).toBeInTheDocument()
  })

  it('opens a conversation, renames inline and deletes after confirmation', async () => {
    const user = userEvent.setup()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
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

    confirm.mockReturnValue(true)
    await user.click(deleteButton)
    expect(handlers.onDelete).toHaveBeenCalledWith('thread-a')
  })

  it('disables conversation actions while pending', () => {
    renderConversationList({ pending: true })

    expect(
      screen.getByRole('button', { name: '打开 Conversation B' }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: '重命名 Conversation A' }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: '删除 Conversation A' }),
    ).toBeDisabled()
  })

  it('renders an empty list without date groups', () => {
    renderConversationList({ items: [] })
    expect(screen.getByText('0')).toBeInTheDocument()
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

  it('keeps the conversation navigation scrollable', () => {
    renderConversationList()
    expect(screen.getByRole('navigation', { name: '会话列表' })).toHaveClass(
      'min-h-0',
      'flex-1',
      'overflow-y-auto',
    )
  })
})
