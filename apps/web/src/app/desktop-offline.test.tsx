import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'

import { Session } from '@/features/auth/session'
import * as auth from '@/features/auth/api'
import { renderWithRouter } from '@/test/router'

vi.mock('@/features/chat/conversations/api', async importOriginal => ({
  ...(await importOriginal<
    typeof import('@/features/chat/conversations/api')
  >()),
  listConversations: async () => [],
}))

vi.mock('@/lib/config', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/config')>()),
  IS_DESKTOP: true,
}))

const guest = { kind: 'anonymous' as const, id: 'guest', name: '', email: '' }

it('keeps the desktop workspace blocked through retries until the session resolves', async () => {
  const user = userEvent.setup()
  const checking = Promise.withResolvers<auth.Account>()
  let phase: 'offline' | 'still offline' | 'checking' = 'offline'
  const read = vi.spyOn(auth, 'readAccount').mockImplementation(async () => {
    if (phase === 'checking') return checking.promise
    throw new Error(phase)
  })
  await renderWithRouter({ liveSession: true })
  const main = await screen.findByRole('main')
  await within(main).findByRole('alert')
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(screen.getByRole('button', { name: '游客' })).toBeDisabled()
  const retry = within(main).getByRole('button', { name: '重新连接' })
  const before = read.mock.calls.length
  phase = 'still offline'
  await user.click(retry)
  expect(read).toHaveBeenCalledTimes(before + 1)
  expect(retry).toBeEnabled()
  phase = 'checking'
  await user.click(retry)
  expect(read).toHaveBeenCalledTimes(before + 2)
  expect(retry).toBeDisabled()
  expect(screen.queryByRole('textbox')).toBeNull()
  await act(async () => checking.resolve(guest))
  await act(() => vi.dynamicImportSettled())
  expect(await screen.findByRole('textbox')).toBeEnabled()
  expect(screen.queryByRole('alert')).toBeNull()
})

it('blocks private content and retries verification when storage becomes available', async () => {
  const user = userEvent.setup()
  const read = vi.spyOn(auth, 'readAccount').mockResolvedValue(guest)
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

it('rejects a late verification from the previous workspace', async () => {
  const previous = {
    kind: 'member' as const,
    id: 'a',
    name: 'A',
    email: 'a@example.org',
  }
  const current = { ...previous, id: 'b', name: 'B' }
  const late = Promise.withResolvers<auth.Account>()
  const read = vi.spyOn(auth, 'readAccount').mockResolvedValue(previous)
  const session = new Session()
  try {
    await session.verify()
    if (session.state.kind !== 'ready') throw Error('expected ready session')
    const { scope } = session.state
    read.mockReturnValue(late.promise)
    const stale = session.verify()
    const signal = read.mock.calls.at(-1)![0]
    read.mockResolvedValue(current)
    await session.verify()
    expect(signal.aborted).toBe(true)
    expect(scope.signal.aborted).toBe(true)
    late.resolve(previous)
    await stale
    expect(session.state).toMatchObject({
      kind: 'ready',
      account: current,
      scope: { userId: 'b' },
    })
  } finally {
    session.dispose()
    read.mockRestore()
  }
})

vi.mock(
  '@/features/chat/conversations/organization-api',
  async importOriginal => ({
    ...(await importOriginal<
      typeof import('@/features/chat/conversations/organization-api')
    >()),
    ...(await import('@/test/sidebar-api')),
  }),
)
