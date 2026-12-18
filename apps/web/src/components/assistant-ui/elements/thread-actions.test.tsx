import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ThreadHarness } from './test/thread-harness'
import type { ThreadActions } from './thread.aui'

function Conversation({ actions }: { actions?: ThreadActions }) {
  return (
    <ThreadHarness
      actions={actions}
      initialMessages={[
        { id: 'one', role: 'user', parts: [{ type: 'text', text: 'First' }] },
        {
          id: 'two',
          role: 'assistant',
          parts: [{ type: 'text', text: 'Reply' }],
        },
        { id: 'three', role: 'user', parts: [{ type: 'text', text: 'Last' }] },
      ]}
    />
  )
}

beforeEach(() => {
  const matches = HTMLElement.prototype.matches
  vi.spyOn(HTMLElement.prototype, 'matches').mockImplementation(function (
    this: HTMLElement,
    selector: string,
  ) {
    return selector === ':hover' || matches.call(this, selector)
  })
})

afterEach(() => vi.restoreAllMocks())

it('omits optional actions until supplied and forks the selected reply', async () => {
  const user = userEvent.setup()
  const view = render(<Conversation />)
  await screen.findByText('Reply')
  expect(screen.queryByRole('button', { name: 'Fork' })).toBeNull()
  expect(screen.queryByRole('button', { name: '编辑' })).toBeNull()

  const onFork = vi.fn(async () => true)
  view.rerender(<Conversation actions={{ onFork }} />)
  await user.click(await screen.findByRole('button', { name: 'Fork' }))
  expect(onFork).toHaveBeenCalledExactlyOnceWith('two')
})

it('edits only the supplied message and reports cancellation without submitting', async () => {
  const user = userEvent.setup()
  const onEditCancel = vi.fn()
  const onEditSubmit = vi.fn()
  render(
    <Conversation
      actions={{ editableMessageId: 'one', onEditSubmit, onEditCancel }}
    />,
  )
  await user.click(await screen.findByRole('button', { name: '编辑' }))
  expect(screen.getByDisplayValue('First')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '取消' }))
  expect(onEditCancel).toHaveBeenCalledOnce()
  expect(onEditSubmit).not.toHaveBeenCalled()
})
