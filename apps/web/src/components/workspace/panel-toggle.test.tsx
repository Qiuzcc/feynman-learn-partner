import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { PanelToggle } from './panel-toggle'

describe('PanelToggle', () => {
  it('labels the sidebar toggle by its collapsed state', () => {
    const { rerender } = render(
      <PanelToggle side="left" collapsed={false} onToggle={() => {}} />,
    )
    expect(
      screen.getByRole('button', { name: '收起会话栏' }),
    ).toBeInTheDocument()

    rerender(<PanelToggle side="left" collapsed onToggle={() => {}} />)
    expect(
      screen.getByRole('button', { name: '展开会话栏' }),
    ).toBeInTheDocument()
  })

  it('labels the knowledge doc toggle by its collapsed state', () => {
    const { rerender } = render(
      <PanelToggle side="right" collapsed={false} onToggle={() => {}} />,
    )
    expect(
      screen.getByRole('button', { name: '收起知识文档面板' }),
    ).toBeInTheDocument()

    rerender(<PanelToggle side="right" collapsed onToggle={() => {}} />)
    expect(
      screen.getByRole('button', { name: '展开知识文档面板' }),
    ).toBeInTheDocument()
  })

  it('calls onToggle when clicked', async () => {
    const user = userEvent.setup()
    const onToggle = vi.fn()

    render(<PanelToggle side="left" collapsed={false} onToggle={onToggle} />)
    await user.click(screen.getByRole('button', { name: '收起会话栏' }))

    expect(onToggle).toHaveBeenCalledTimes(1)
  })

  it('renders the panel icon for each side and keeps it when collapsed', () => {
    const { rerender } = render(
      <PanelToggle side="left" collapsed={false} onToggle={() => {}} />,
    )
    expect(
      screen
        .getByRole('button', { name: '收起会话栏' })
        .querySelector('[data-icon="panel-left"]'),
    ).not.toBeNull()

    rerender(<PanelToggle side="left" collapsed onToggle={() => {}} />)
    expect(
      screen
        .getByRole('button', { name: '展开会话栏' })
        .querySelector('[data-icon="panel-left"]'),
    ).not.toBeNull()

    rerender(<PanelToggle side="right" collapsed={false} onToggle={() => {}} />)
    expect(
      screen
        .getByRole('button', { name: '收起知识文档面板' })
        .querySelector('[data-icon="panel-right"]'),
    ).not.toBeNull()
  })
})
