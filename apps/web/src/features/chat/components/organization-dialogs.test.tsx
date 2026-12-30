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
it('cancels folder removal without calling the service', async () => {
  const submit = vi.fn(),
    close = vi.fn()
  render(
    <OrganizationDialog
      title="删除"
      warning="保留会话"
      onSubmit={submit}
      onClose={close}
    />,
  )
  await userEvent.click(screen.getByRole('button', { name: '取消' }))
  expect(submit).not.toHaveBeenCalled()
  expect(close).toHaveBeenCalledOnce()
})
