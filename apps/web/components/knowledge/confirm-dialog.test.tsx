import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { ConfirmDialog } from './confirm-dialog'

function renderDialog(overrides: Partial<Parameters<typeof ConfirmDialog>[0]> = {}) {
  const props = {
    open: true,
    title: '删除文档？',
    description: '此操作无法撤销。',
    confirmLabel: '删除',
    onConfirm: vi.fn(),
    onCancel: vi.fn(),
    ...overrides,
  }
  render(<ConfirmDialog {...props} />)
  return props
}

describe('ConfirmDialog', () => {
  it('renders an accessible confirmation dialog', async () => {
    const user = userEvent.setup()
    const props = renderDialog()

    const dialog = screen.getByRole('alertdialog', { name: '删除文档？' })
    expect(dialog).toHaveTextContent('此操作无法撤销。')
    await user.click(screen.getByRole('button', { name: '删除' }))
    expect(props.onConfirm).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: '取消' }))
    expect(props.onCancel).toHaveBeenCalledTimes(1)
  })

  it('renders nothing when closed', () => {
    renderDialog({ open: false })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('cancels on Escape', async () => {
    const user = userEvent.setup()
    const props = renderDialog()

    await user.keyboard('{Escape}')
    expect(props.onCancel).toHaveBeenCalledTimes(1)
    expect(props.onConfirm).not.toHaveBeenCalled()
  })
})
