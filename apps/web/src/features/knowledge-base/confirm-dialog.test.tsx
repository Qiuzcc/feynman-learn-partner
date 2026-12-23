import { useState } from 'react'
import { WorkspaceMask } from '@/components/workspace/workspace-mask'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { ConfirmDialog } from './confirm-dialog'

function renderDialog(
  overrides: Partial<Parameters<typeof ConfirmDialog>[0]> = {},
) {
  const props = {
    open: true,
    title: '删除文档？',
    description: '此操作无法撤销。',
    confirmLabel: '删除',
    onConfirm: vi.fn(),
    onCancel: vi.fn(),
    ...overrides,
  }
  const { rerender } = render(<ConfirmDialog {...props} />)
  return Object.assign(props, {
    rerender: (open: boolean) =>
      rerender(<ConfirmDialog {...props} open={open} />),
  })
}

describe('ConfirmDialog', () => {
  it('renders an accessible confirmation dialog', async () => {
    const user = userEvent.setup()
    const props = renderDialog()

    const dialog = screen.getByRole('alertdialog')
    expect(dialog).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '删除' }))
    expect(props.onConfirm).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: '取消' }))
    expect(props.onCancel).toHaveBeenCalledTimes(1)
  })

  it('renders nothing when closed', () => {
    renderDialog({ open: false })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('traps Tab and Shift+Tab within the dialog', async () => {
    const user = userEvent.setup()
    render(
      <>
        <button type="button">背景按钮</button>
        <ConfirmDialog
          open
          title="删除文档？"
          description="无法撤销"
          confirmLabel="删除"
          cancelLabel="取消"
          secondaryLabel="继续编辑"
          onSecondary={() => {}}
          onConfirm={() => {}}
          onCancel={() => {}}
        />
      </>,
    )
    const cancel = screen.getByRole('button', { name: '取消' })
    expect(cancel).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: '继续编辑' })).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: '删除' })).toHaveFocus()
    await user.tab()
    expect(cancel).toHaveFocus()
    await user.tab({ shift: true })
    expect(screen.getByRole('button', { name: '删除' })).toHaveFocus()
  })

  it('makes background inert and restores focus to the trigger on close', async () => {
    const user = userEvent.setup()
    const background = document.createElement('div')
    background.innerHTML = '<button type="button">背景按钮</button>'
    document.body.append(background)
    const trigger = background.querySelector('button')!
    trigger.focus()
    const props = renderDialog()
    expect(background).toHaveAttribute('inert')
    await user.click(screen.getByRole('button', { name: '取消' }))
    expect(props.onCancel).toHaveBeenCalledTimes(1)

    // Re-render through the returned props to simulate the controlled close.
    props.rerender(false)
    expect(background).not.toHaveAttribute('inert')
    await waitFor(() => expect(trigger).toHaveFocus())
    props.rerender(true)
    expect(background).toHaveAttribute('inert')
    props.rerender(false)
    trigger.remove()
  })

  it('does not make the dialog inert through its React root', () => {
    const { container } = render(
      <>
        <button type="button">背景按钮</button>
        <ConfirmDialog
          open
          title="删除文档？"
          description="无法撤销"
          confirmLabel="删除"
          onConfirm={() => {}}
          onCancel={() => {}}
        />
      </>,
    )

    const dialog = screen.getByRole('alertdialog')
    expect(container).toHaveAttribute('inert')
    expect(dialog.closest('[inert]')).toBeNull()
  })

  it('cancels on Escape', async () => {
    const user = userEvent.setup()
    const props = renderDialog()

    await user.keyboard('{Escape}')
    expect(props.onCancel).toHaveBeenCalledTimes(1)
    expect(props.onConfirm).not.toHaveBeenCalled()
  })
})

it('keeps focus inside a reopened dialog', async () => {
  const trigger = document.createElement('button')
  const background = document.createElement('div')
  background.setAttribute('inert', '')
  document.body.append(trigger, background)
  try {
    trigger.focus()
    const dialog = renderDialog()
    dialog.rerender(false)
    dialog.rerender(true)
    await Promise.resolve()
    expect(screen.getByRole('button', { name: '取消' })).toHaveFocus()
    dialog.rerender(false)
    await waitFor(() => expect(trigger).toHaveFocus())
    expect(background).toHaveAttribute('inert')
    dialog.rerender(true)
    trigger.remove()
    dialog.rerender(false)
    await Promise.resolve()
    expect(document.activeElement).toBe(document.body)
  } finally {
    trigger.remove()
    background.remove()
  }
})

it('restores the original trigger after verification temporarily masks the dialog', async () => {
  function Workspace({ masked }: { masked: boolean }) {
    const [open, setOpen] = useState(false)
    return (
      <div inert={masked}>
        <WorkspaceMask.Provider value={masked}>
          <button onClick={() => setOpen(true)}>打开</button>
          <ConfirmDialog
            open={open}
            title="删除文档？"
            description="无法撤销"
            confirmLabel="删除"
            onConfirm={vi.fn()}
            onCancel={() => setOpen(false)}
          />
        </WorkspaceMask.Provider>
      </div>
    )
  }

  const user = userEvent.setup()
  const view = render(<Workspace masked={false} />)
  const trigger = screen.getByRole('button', { name: '打开' })
  await user.click(trigger)
  expect(screen.getByRole('button', { name: '取消' })).toHaveFocus()
  view.rerender(<Workspace masked />)
  await Promise.resolve()
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(trigger).not.toHaveFocus()
  view.rerender(<Workspace masked={false} />)
  expect(screen.getByRole('button', { name: '取消' })).toHaveFocus()
  await user.keyboard('{Escape}')
  await waitFor(() => expect(trigger).toHaveFocus())
})
