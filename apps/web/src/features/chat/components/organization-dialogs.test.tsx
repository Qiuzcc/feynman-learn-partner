import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { it, vi, expect } from 'vitest'
import { ConversationApiError } from '@/lib/http/request'
import { OrganizationDialog } from './organization-dialogs'
it('preserves the name on conflict and closes only after success', async () => {
  const user = userEvent.setup(),
    close = vi.fn(),
    submit = vi
      .fn()
      .mockRejectedValueOnce(new ConversationApiError('conflict', 409))
      .mockResolvedValueOnce(undefined)
  render(
    <OrganizationDialog title="新建文件夹" onSubmit={submit} onClose={close} />,
  )
  const input = screen.getByRole('textbox')
  await user.type(input, 'Backend{Enter}')
  await screen.findByRole('alert')
  expect(input).toHaveValue('Backend')
  expect(close).not.toHaveBeenCalled()
  await user.type(input, ' 2{Enter}')
  expect(submit).toHaveBeenLastCalledWith('Backend 2')
  expect(close).toHaveBeenCalledOnce()
})
it('skips an unchanged name and closes a vanished folder editor', async () => {
  const user = userEvent.setup(),
    close = vi.fn(),
    submit = vi.fn().mockRejectedValue(new ConversationApiError('gone', 404))
  render(
    <OrganizationDialog
      title="重命名文件夹"
      initial="Dir"
      onSubmit={submit}
      onClose={close}
    />,
  )
  const input = screen.getByRole('textbox')
  await user.type(input, ' {Enter}')
  expect(submit).not.toHaveBeenCalled()
  expect(close).toHaveBeenCalledOnce()
  await user.type(input, '2{Enter}')
  expect(submit).toHaveBeenCalledOnce()
  expect(close).toHaveBeenCalledTimes(2)
})
