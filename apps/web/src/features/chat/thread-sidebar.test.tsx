import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLocation } from '@tanstack/react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { renderWithProbeRouter } from '@/test/router'
import type { Conversation } from '@/features/chat/api'
import { ThreadSidebar } from './thread-sidebar'

// 2026-12-10 10:00 本地时间，分组边界固定。
const NOW = new Date(2026, 11, 10, 10, 0, 0)

function conversation(
  id: string,
  title: string,
  updatedAt: Date,
): Conversation {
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

function LocationProbe() {
  const { pathname } = useLocation()
  return <output data-testid="pathname">{pathname}</output>
}

async function renderSidebar(
  options: {
    pending?: boolean
    items?: Conversation[]
    selectedId?: string | null
  } = {},
) {
  const handlers = {
    onNew: vi.fn(),
    onSelect: vi.fn(),
    onRename: vi.fn(),
    onDelete: vi.fn(),
  }

  const { unmount } = await renderWithProbeRouter(
    <>
      <ThreadSidebar
        conversations={options.items ?? conversations}
        selectedId={
          options.selectedId === undefined ? 'thread-a' : options.selectedId
        }
        pending={options.pending ?? false}
        now={NOW}
        {...handlers}
      />
      <LocationProbe />
    </>,
    { initialEntries: ['/chat/thread-a'] },
  )

  return { ...handlers, unmount }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ThreadSidebar', () => {
  it('renders the three zones', async () => {
    await renderSidebar()

    const top = screen.getByTestId('sidebar-top')
    const middle = screen.getByTestId('sidebar-middle')
    const bottom = screen.getByTestId('sidebar-bottom')

    expect(within(top).getByText('费曼学习搭档')).toBeInTheDocument()
    expect(
      within(top).getByRole('button', { name: '新建会话' }),
    ).toBeInTheDocument()
    expect(
      within(top).getByRole('button', { name: '知识库' }),
    ).toBeInTheDocument()
    expect(within(middle).getByText('会话')).toBeInTheDocument()
    expect(
      within(bottom).getByRole('button', { name: '切换到浅色主题' }),
    ).toBeInTheDocument()
    expect(
      within(bottom).getByRole('button', { name: '设置' }),
    ).toBeInTheDocument()
  })

  it('shows the conversation count in the zone title', async () => {
    await renderSidebar()

    expect(
      within(screen.getByTestId('sidebar-middle')).getByText('2'),
    ).toBeInTheDocument()
  })

  it('groups conversations by day and hides empty groups', async () => {
    const items = [
      conversation('today', 'Today chat', new Date(2026, 11, 10, 9, 0, 0)),
      conversation(
        'yesterday',
        'Yesterday chat',
        new Date(2026, 11, 9, 20, 0, 0),
      ),
      conversation('earlier', 'Earlier chat', new Date(2026, 11, 1, 20, 0, 0)),
    ]

    const { unmount } = await renderSidebar({ items })
    const middle = screen.getByTestId('sidebar-middle')
    expect(within(middle).getByText('今天')).toBeInTheDocument()
    expect(within(middle).getByText('昨天')).toBeInTheDocument()
    expect(within(middle).getByText('更早')).toBeInTheDocument()
    unmount()

    await renderSidebar({ items: [items[0]!, items[2]!] })
    expect(
      within(screen.getByTestId('sidebar-middle')).queryByText('昨天'),
    ).not.toBeInTheDocument()
  })

  it('keeps the actions reachable and only visible on the selected row', async () => {
    await renderSidebar()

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
    const handlers = await renderSidebar()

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

  it('creates a conversation', async () => {
    const user = userEvent.setup()
    const handlers = await renderSidebar()

    await user.click(screen.getByRole('button', { name: '新建会话' }))
    expect(handlers.onNew).toHaveBeenCalledTimes(1)
  })

  it('disables actions while pending', async () => {
    await renderSidebar({ pending: true })

    expect(screen.getByRole('button', { name: '新建会话' })).toBeDisabled()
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

  it('navigates to the knowledge base and settings routes', async () => {
    const user = userEvent.setup()
    await renderSidebar()

    await user.click(screen.getByRole('button', { name: '知识库' }))
    expect(screen.getByTestId('pathname')).toHaveTextContent('/knowledge')
    expect(screen.getByRole('button', { name: '知识库' })).toHaveAttribute(
      'aria-current',
      'page',
    )

    await user.click(screen.getByRole('button', { name: '设置' }))
    expect(screen.getByTestId('pathname')).toHaveTextContent('/settings')
    expect(screen.getByRole('button', { name: '设置' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })
})
