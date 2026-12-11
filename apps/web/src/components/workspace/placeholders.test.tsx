import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'

import { ChatHeader } from '@/components/workspace/chat-header'
import { SettingsPlaceholder } from '@/routes/settings/-settings-placeholder'

describe('placeholder pages', () => {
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

  it('keeps the disclaimer as the default subtitle', () => {
    render(<ChatHeader title="x" />)

    expect(screen.getByText('内容由大模型生成，请注意甄别')).toBeInTheDocument()
  })
})
