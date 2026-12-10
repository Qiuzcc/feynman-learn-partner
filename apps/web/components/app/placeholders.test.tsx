import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'

import { ChatHeader } from '@/components/chat/chat-header'
import { KnowledgePlaceholder } from './knowledge-placeholder'
import { SettingsPlaceholder } from './settings-placeholder'

describe('placeholder pages', () => {
  it('renders the knowledge placeholder with a sidebar toggle', () => {
    render(
      <MemoryRouter>
        <KnowledgePlaceholder
          sidebarCollapsed={false}
          onToggleSidebar={() => {}}
        />
      </MemoryRouter>,
    )

    expect(
      within(screen.getByTestId('chat-header')).getByText('知识库'),
    ).toBeInTheDocument()
    expect(screen.getByText('占位 · 后续实现')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: '收起会话栏' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByText('内容由大模型生成，请注意甄别'),
    ).not.toBeInTheDocument()
  })

  it('renders the settings placeholder', () => {
    render(
      <MemoryRouter>
        <SettingsPlaceholder
          sidebarCollapsed={false}
          onToggleSidebar={() => {}}
        />
      </MemoryRouter>,
    )

    expect(
      within(screen.getByTestId('chat-header')).getByText('设置'),
    ).toBeInTheDocument()
    expect(screen.getByText('占位 · 后续实现')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: '收起会话栏' }),
    ).toBeInTheDocument()
  })

  it('expands the sidebar from the placeholder header', async () => {
    const user = userEvent.setup()
    const onToggleSidebar = vi.fn()

    render(
      <MemoryRouter>
        <KnowledgePlaceholder
          sidebarCollapsed
          onToggleSidebar={onToggleSidebar}
        />
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('button', { name: '展开会话栏' }))
    expect(onToggleSidebar).toHaveBeenCalledTimes(1)
  })

  it('keeps the disclaimer as the default subtitle', () => {
    render(<ChatHeader title="x" />)

    expect(screen.getByText('内容由大模型生成，请注意甄别')).toBeInTheDocument()
  })
})
