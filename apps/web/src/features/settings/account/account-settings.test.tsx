// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { SessionProvider, useSession } from '@/features/auth/session-provider'
import { AccountSettings as Account } from './account-settings'

const nextName = 'New name'
const currentPassword = 'old-password'
const newPassword = 'changed-password'

function Profile() {
  const { state } = useSession()
  return (
    <output>{state.kind === 'ready' ? state.account.name : state.kind}</output>
  )
}

async function setup(status = 200) {
  const user = { id: 'A', email: 'a@example.org', name: 'Original' }
  const signOut = vi.fn()
  const write = vi.fn()
  const identity = vi.fn()
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname
    if (path === '/auth/get-session')
      return Response.json(signOut.mock.calls.length ? null : { user })
    if (path === '/identity') {
      identity()
      return Response.json({ kind: 'member', userId: user.id })
    }
    if (path === '/auth/sign-out') signOut()
    if (path === '/auth/update-user' && status === 200)
      user.name = 'Server name'
    write(
      path,
      JSON.parse(String(init.body)),
      new Headers(init.headers).get('X-Expected-User-Id'),
    )
    return Response.json({}, { status })
  })
  render(
    <SessionProvider>
      <Profile />
      <Account />
    </SessionProvider>,
  )
  await screen.findByText('Original', { selector: 'output' })
  return { signOut, write, identity }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

function input(label: string, value: string) {
  const element = screen.getByLabelText(label) as HTMLInputElement
  fireEvent.change(element, { target: { value } })
  return element
}

function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }))
}

async function openPassword(confirm = newPassword) {
  click('修改密码')
  await screen.findByRole('dialog')
  input('当前密码', currentPassword)
  input('新密码', newPassword)
  input('确认新密码', confirm)
}

it('keeps email read-only and refreshes the shared profile after saving only the name', async () => {
  const { write } = await setup()
  expect(
    (screen.getByDisplayValue('a@example.org') as HTMLInputElement).readOnly,
  ).toBe(true)
  input('昵称', nextName)
  click('保存设置')
  await screen.findByText('Server name', { selector: 'output' })
  expect(screen.getByLabelText('昵称')).toHaveValue('Server name')
  expect(
    await within(screen.getByLabelText('昵称').closest('form')!).findByRole(
      'status',
    ),
  ).not.toBeEmptyDOMElement()
  const [path, updateBody, owner] = write.mock.calls[0]
  expect([path, owner]).toEqual(['/auth/update-user', 'A'])
  expect(updateBody).toEqual({ name: nextName })
})

it('preserves edits when saving fails', async () => {
  await setup(500)
  input('昵称', nextName)
  click('保存设置')
  await screen.findByRole('alert')
  expect(screen.getByDisplayValue(nextName)).toBeTruthy()
})

it('rejects mismatched confirmation and discards passwords on cancel', async () => {
  const { write } = await setup()
  await openPassword('different')
  click('确认修改')
  await screen.findByRole('alert')
  click('取消')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  click('修改密码')
  await screen.findByRole('dialog')
  for (const label of ['当前密码', '新密码', '确认新密码']) {
    expect((screen.getByLabelText(label) as HTMLInputElement).value).toBe('')
  }
  expect(write).not.toHaveBeenCalled()
})

it('revokes other sessions and verifies the current account again', async () => {
  const { write, identity } = await setup()
  await openPassword()
  click('确认修改')
  await waitFor(() => expect(identity).toHaveBeenCalledTimes(2))
  const [path, changeBody, owner] = write.mock.calls[0]
  expect([path, owner]).toEqual(['/auth/change-password', 'A'])
  expect(changeBody.revokeOtherSessions).toBe(true)
  expect(changeBody).toMatchObject({ currentPassword, newPassword })
  expect(screen.queryByRole('dialog')).toBeNull()
  await screen.findByDisplayValue('a@example.org')
})

it('keeps the current identity and dialog after an incorrect password', async () => {
  const { identity, signOut } = await setup(400)
  await openPassword()
  click('确认修改')
  await screen.findByRole('alert')
  expect(screen.getByRole('dialog')).toBeTruthy()
  expect(screen.getByText('Original', { selector: 'output' })).toBeTruthy()
  expect(identity).toHaveBeenCalledTimes(1)
  expect(signOut).not.toHaveBeenCalled()
})

it('signs out once and drops private inputs', async () => {
  const { signOut } = await setup()
  input('昵称', nextName)
  click('退出登录')
  await screen.findByText('signedOut')
  expect(signOut).toHaveBeenCalledTimes(1)
  expect(screen.queryByDisplayValue(nextName)).toBeNull()
})

it('cancels edits locally and keeps account actions out of the profile form', async () => {
  const { write } = await setup()
  expect(
    screen.getByRole('button', { name: '退出登录' }).closest('form'),
  ).toBeNull()
  input('昵称', '   ')
  expect(screen.getByRole('button', { name: '保存设置' })).toBeDisabled()
  click('取消更改')
  expect(screen.getByLabelText('昵称')).toHaveValue('Original')
  expect(write).not.toHaveBeenCalled()
})
