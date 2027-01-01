import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { NewConversationButton } from './new-conversation-button'

describe('NewConversationButton', () => {
  it('calls onNew when clicked', async () => {
    const onNew = vi.fn()
    const user = userEvent.setup()
    render(<NewConversationButton disabled={false} onNew={onNew} />)

    await user.click(screen.getByRole('button', { name: '新建会话' }))
    expect(onNew).toHaveBeenCalledTimes(1)
    expect(
      screen.getByRole('button', { name: '新建会话' }),
    ).not.toHaveAttribute('aria-current')
  })

  it('disables the action while disabled', () => {
    render(<NewConversationButton disabled onNew={vi.fn()} />)
    expect(screen.getByRole('button', { name: '新建会话' })).toBeDisabled()
  })
})
