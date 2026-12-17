import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'

import * as auth from '@/features/auth/api'
import { renderWithRouter } from '@/test/router'

vi.mock('@/lib/config', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/config')>()),
  IS_DESKTOP: true,
}))

it('keeps the desktop workspace blocked through retries until the session resolves', async () => {
  const user = userEvent.setup()
  let finish!: (account: null) => void
  vi.spyOn(auth, 'readAccount')
    .mockRejectedValueOnce(new Error('offline'))
    .mockRejectedValueOnce(new Error('still offline'))
    .mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = resolve
        }),
    )

  await renderWithRouter({ liveSession: true })
  const main = await screen.findByRole('main')
  await within(main).findByRole('alert')
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(screen.getByRole('button', { name: '登录' })).toBeDisabled()
  const retry = within(main).getByRole('button', { name: '重新连接' })
  await user.click(retry)
  expect(retry).toBeEnabled()
  await user.click(retry)
  expect(retry).toBeDisabled()
  expect(screen.queryByRole('textbox')).toBeNull()
  await act(async () => finish(null))
  expect(await screen.findByRole('textbox')).toBeEnabled()
  expect(screen.queryByRole('alert')).toBeNull()
})

it('blocks private content and retries verification when storage becomes available', async () => {
  const user = userEvent.setup()
  const read = vi.spyOn(auth, 'readAccount').mockResolvedValue(null)
  const original = Storage.prototype.getItem
  const storage = vi
    .spyOn(Storage.prototype, 'getItem')
    .mockImplementation(function (this: Storage, key) {
      if (key.startsWith('pending-sign-out:'))
        throw new DOMException('Blocked', 'SecurityError')
      return original.call(this, key)
    })
  try {
    await renderWithRouter({ liveSession: true })
    const main = await screen.findByRole('main')
    await within(main).findByRole('alert')
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(read).not.toHaveBeenCalled()
    storage.mockRestore()
    await user.click(within(main).getByRole('button', { name: '重新检查' }))
    expect(await screen.findByRole('textbox')).toBeEnabled()
    expect(read).toHaveBeenCalled()
  } finally {
    storage.mockRestore()
    read.mockRestore()
  }
})
