import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Conversation } from '@/lib/api'
import { ThreadSidebar } from './thread-sidebar'

const conversations: Conversation[] = [
  {
    id: 'thread-a',
    resourceId: 'resource-a',
    title: 'Conversation A',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'thread-b',
    resourceId: 'resource-a',
    title: 'Conversation B',
    createdAt: '2026-01-02T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  },
]

function renderSidebar(pending = false) {
  const handlers = {
    onNew: vi.fn(),
    onSelect: vi.fn(),
    onRename: vi.fn(),
    onDelete: vi.fn(),
  }
  render(
    <ThreadSidebar
      conversations={conversations}
      selectedId="thread-a"
      pending={pending}
      {...handlers}
    />,
  )
  return handlers
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ThreadSidebar', () => {
  it('creates and selects conversations', async () => {
    const user = userEvent.setup()
    const handlers = renderSidebar()

    await user.click(screen.getByRole('button', { name: 'New conversation' }))
    await user.click(
      screen.getByRole('button', { name: 'Open Conversation B' }),
    )

    expect(handlers.onNew).toHaveBeenCalledTimes(1)
    expect(handlers.onSelect).toHaveBeenCalledWith('thread-b')
  })

  it('renames a conversation inline', async () => {
    const user = userEvent.setup()
    const handlers = renderSidebar()

    await user.click(
      screen.getByRole('button', { name: 'Rename Conversation A' }),
    )
    const input = screen.getByRole('textbox', { name: 'Conversation title' })
    await user.clear(input)
    await user.type(input, 'Renamed conversation')
    await user.click(screen.getByRole('button', { name: 'Save title' }))

    expect(handlers.onRename).toHaveBeenCalledWith(
      'thread-a',
      'Renamed conversation',
    )
  })

  it('does not submit a blank title', async () => {
    const user = userEvent.setup()
    const handlers = renderSidebar()

    await user.click(
      screen.getByRole('button', { name: 'Rename Conversation A' }),
    )
    await user.clear(
      screen.getByRole('textbox', { name: 'Conversation title' }),
    )
    await user.click(screen.getByRole('button', { name: 'Save title' }))

    expect(handlers.onRename).not.toHaveBeenCalled()
    expect(
      screen.getByRole('textbox', { name: 'Conversation title' }),
    ).toBeInTheDocument()
  })

  it('deletes only after confirmation', async () => {
    const user = userEvent.setup()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const handlers = renderSidebar()
    const deleteButton = screen.getByRole('button', {
      name: 'Delete Conversation A',
    })

    await user.click(deleteButton)
    expect(handlers.onDelete).not.toHaveBeenCalled()

    confirm.mockReturnValue(true)
    await user.click(deleteButton)
    expect(handlers.onDelete).toHaveBeenCalledWith('thread-a')
  })

  it('disables actions while a transition is pending', () => {
    renderSidebar(true)

    expect(
      screen.getByRole('button', { name: 'New conversation' }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Open Conversation B' }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Rename Conversation A' }),
    ).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Delete Conversation A' }),
    ).toBeDisabled()
  })

  it('renders the theme control in the sidebar footer', () => {
    renderSidebar()

    expect(
      screen.getByRole('button', { name: 'Switch to light theme' }),
    ).toBeInTheDocument()
  })
})
