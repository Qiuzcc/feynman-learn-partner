import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { it, expect, vi } from 'vitest'
import { FolderMenu } from './folder-menu'

it('keeps deletion open while pending and supports retry after failure', async () => {
  const user = userEvent.setup()
  let reject!: (error: Error) => void
  const removeFolder = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((_, fail) => {
          reject = fail
        }),
    )
    .mockResolvedValue(undefined)
  render(
    <FolderMenu
      folder={{
        id: 'folder',
        name: '示例',
        createdAt: new Date().toISOString(),
        count: 1,
        totalCount: 2,
      }}
      organization={{
        isFolderPending: () => false,
        renameFolder: vi.fn(),
        removeFolder,
      }}
      onCreate={vi.fn()}
    />,
  )
  await user.click(screen.getByRole('button', { name: /文件夹操作/ }))
  await user.click(await screen.findByRole('menuitem', { name: '删除文件夹' }))
  const first = await screen.findByRole('alertdialog')
  await user.click(within(first).getByRole('button', { name: '取消' }))
  expect(removeFolder).not.toHaveBeenCalled()
  expect(first).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /文件夹操作/ }))
  await user.click(await screen.findByRole('menuitem', { name: '删除文件夹' }))
  const dialog = await screen.findByRole('alertdialog')
  const confirm = within(dialog).getByRole('button', { name: '删除' })
  await user.click(confirm)
  expect(confirm).toBeDisabled()
  await user.keyboard('{Escape}')
  expect(dialog).toBeInTheDocument()
  reject(new Error('offline'))
  await within(dialog).findByRole('alert')
  await user.click(confirm)
  expect(removeFolder).toHaveBeenCalledTimes(2)
  expect(removeFolder).toHaveBeenLastCalledWith('folder')
  await waitFor(() => expect(dialog).not.toBeInTheDocument())
})
