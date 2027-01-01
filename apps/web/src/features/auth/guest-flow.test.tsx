import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '@/test/router'

const { send, createGuest, privateRequests } = vi.hoisted(() => ({
  send: vi.fn(),
  createGuest: vi.fn(),
  privateRequests: [] as string[],
}))
vi.mock('@/features/chat/conversations/api', async importOriginal => ({
  ...(await importOriginal<
    typeof import('@/features/chat/conversations/api')
  >()),
  listConversations: async () => {
    privateRequests.push('list')
    return []
  },
  getWelcomeSuggestions: async () => {
    privateRequests.push('suggestions')
    return []
  },
  createConversation: send,
}))
let registrationOpen = true
let signedIn = false
let offline = false
const posts: string[] = []
const onSignUp = vi.fn()
beforeEach(() => {
  localStorage.clear()
  let anonymous = false
  createGuest.mockImplementation(() => {
    anonymous = true
    return Response.json(
      { userId: 'guest', kind: 'anonymous' },
      { status: 201 },
    )
  })
  vi.clearAllMocks()
  registrationOpen = true
  signedIn = offline = false
  privateRequests.length = posts.length = 0
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = new URL(url, location.origin).pathname
    if (path === '/public-services/status')
      return new Response(null, { status: 404 })
    if (offline) return new Response(null, { status: 503 })
    if (path === '/auth/registration-status')
      return Response.json({ open: registrationOpen })
    if (path === '/retellings/overview')
      return Response.json({
        days: [],
        documents: [],
        todayMinutes: 0,
        streakDays: 0,
        completedDocumentCount: 0,
      })
    if (path === '/knowledge-docs') return Response.json({ documents: [] })
    if (path === '/guest-sessions') return createGuest()
    if (!signedIn && anonymous) {
      if (path === '/auth/get-session')
        return Response.json({
          user: { id: 'guest', name: '', email: '', isAnonymous: true },
        })
      if (path === '/identity')
        return Response.json({ userId: 'guest', kind: 'anonymous' })
    }
    if (path === '/auth/get-session')
      return Response.json(
        signedIn
          ? { user: { id: 'a', name: 'Alice', email: 'a@example.org' } }
          : null,
      )
    if (path === '/identity')
      return Response.json({ kind: 'member', userId: 'a' })
    if (path.endsWith('/settings')) {
      privateRequests.push(path)
      return Response.json({
        models: [
          {
            id: '1',
            modelId: 'local',
            providerId: 'custom',
            contextWindow: 4096,
            reasoningLevels: [],
          },
        ],
        connections: [],
        searchSettings: { active: null, providers: [] },
        speechSettings: { active: null, version: 0, providers: [] },
        reusableConnections: [],
        providerPresets: [],
        conversationDefaults: {},
      })
    }
    if (init.method === 'POST' && path.startsWith('/auth/')) {
      posts.push(path)
      if (path === '/auth/sign-up/email')
        onSignUp(JSON.parse(String(init.body)))
      if (path === '/auth/sign-up/email' && !registrationOpen)
        return Response.json(
          { code: 'EMAIL_PASSWORD_SIGN_UP_DISABLED' },
          { status: 400 },
        )
      signedIn = path === '/auth/sign-in/email'
    } else privateRequests.push(path)
    return Response.json([])
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

it('masks the model editor during storage revalidation and outage without losing same-user edits', async () => {
  signedIn = true
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
  const user = userEvent.setup()
  await renderWithRouter({
    liveSession: true,
    initialEntries: ['/settings/models'],
  })
  await user.click(await screen.findByRole('button', { name: /编辑 local/ }))
  const dialog = await screen.findByRole('dialog')
  const input = within(dialog).getByLabelText('模型名称')
  fireEvent.change(input, { target: { value: 'unsaved' } })
  expect(input).toBeVisible()
  const original = fetch
  let finish!: (response: Response) => void
  vi.stubGlobal(
    'fetch',
    () =>
      new Promise<Response>(resolve => {
        finish = resolve
      }),
  )
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: null }))
  })
  expect(input).not.toBeVisible()
  expect(screen.queryByRole('dialog')).toBeNull()
  await act(async () => {
    finish(new Response(null, { status: 503 }))
  })
  expect(input).not.toBeVisible()
  expect(screen.queryByRole('dialog')).toBeNull()
  vi.stubGlobal('fetch', original)
  await user.click(await screen.findByRole('button', { name: /重试/ }))
  expect(confirm).not.toHaveBeenCalled()
  expect(
    within(await screen.findByRole('dialog')).getByLabelText('模型名称'),
  ).toHaveValue('unsaved')
  expect(privateRequests.filter(p => p === 'list')).toHaveLength(1)
})

it.each([
  '/',
  '/chat/new',
  '/settings',
  '/settings/appearance',
  '/knowledge',
  '/retellings',
])('creates the anonymous workspace at %s before interaction', async path => {
  const { router } = await renderWithRouter({
    liveSession: true,
    initialEntries: [path],
  })
  await screen.findByRole('button', { name: '游客' })
  expect(createGuest).toHaveBeenCalledOnce()
  expect(privateRequests).not.toContain('suggestions')
  expect(send).not.toHaveBeenCalled()
  if (path === '/knowledge' || path === '/retellings')
    expect(router.state.location.pathname).toBe(path)
})

it('keeps the draft on cancelled login and discards it on successful switch', async () => {
  const user = userEvent.setup()
  await renderWithRouter({ liveSession: true })
  const input = await screen.findByLabelText('消息输入框')
  await user.type(input, 'draft')
  const trigger = screen.getByRole('button', { name: '游客' })
  await user.click(trigger)
  await screen.findByRole('dialog')
  await user.keyboard('{Escape}')
  await waitFor(() => expect(input).toHaveFocus())
  expect(input).toHaveValue('draft')
  await user.click(trigger)
  const dialog = within(await screen.findByRole('dialog'))
  await user.type(dialog.getByLabelText('邮箱'), 'a@example.org')
  await user.type(dialog.getByLabelText('密码'), 'password1{Enter}')
  await screen.findByRole('button', { name: 'Alice' })
  expect(await screen.findByLabelText('消息输入框')).toHaveValue('')
  expect(send).not.toHaveBeenCalled()
  expect(privateRequests).not.toContain('suggestions')
})

it('blocks typing until verification and offers login or explicit retry after rate limiting', async () => {
  const response = Promise.withResolvers<Response>()
  createGuest.mockReturnValueOnce(response.promise)
  await renderWithRouter({ liveSession: true })
  expect(screen.queryByRole('textbox')).toBeNull()
  await act(async () => response.resolve(new Response(null, { status: 429 })))
  await userEvent.click(await screen.findByRole('button', { name: '登录' }))
  await screen.findByRole('dialog')
  await userEvent.keyboard('{Escape}')
  expect(createGuest).toHaveBeenCalledOnce()
  await userEvent.click(screen.getByRole('button', { name: '重试' }))
  await screen.findByRole('button', { name: '游客' })
  expect(createGuest).toHaveBeenCalledTimes(2)
})

it('暂停注册时不收集凭据，仍能返回登录已有账号', async () => {
  registrationOpen = false
  const user = userEvent.setup()
  await renderWithRouter({
    liveSession: true,
    initialEntries: ['/settings/account'],
  })
  const dialog = within(await screen.findByRole('dialog'))
  await user.click(dialog.getByRole('button', { name: /注册/ }))
  await dialog.findByRole('status')
  expect(dialog.queryByRole('textbox')).toBeNull()
  await user.click(dialog.getByRole('button', { name: /登录/ }))
  await user.type(dialog.getByLabelText('邮箱'), 'a@example.org')
  await user.type(dialog.getByLabelText('密码'), 'password1{Enter}')
  await screen.findByRole('button', { name: 'Alice' })
  expect(posts).toEqual(['/auth/sign-in/email'])
})

it('填写表单期间后端暂停注册，提交后返回暂停状态', async () => {
  const user = userEvent.setup()
  await renderWithRouter({
    liveSession: true,
    initialEntries: ['/settings/account'],
  })
  const dialog = within(await screen.findByRole('dialog'))
  expect(dialog.queryByRole('note')).toBeNull()
  await user.click(dialog.getByRole('button', { name: /注册/ }))
  await user.type(await dialog.findByLabelText('昵称'), 'Alice')
  expect(dialog.queryByRole('note')).toBeNull()
  await user.type(dialog.getByLabelText('邮箱'), 'a@example.org')
  await user.type(dialog.getByLabelText('密码'), 'password1')
  registrationOpen = false
  await user.type(dialog.getByLabelText('确认密码'), 'password1{Enter}')
  await dialog.findByRole('status')
  expect(dialog.queryByLabelText('确认密码')).toBeNull()
  expect(posts).toEqual(['/auth/sign-up/email'])
})

it.each([
  ['', 'alice+work', 'alice+work'],
  ['   ', 'alice', 'alice'],
  ['  小明  ', 'alice', '小明'],
  ['', 'a'.repeat(25), 'a'.repeat(24)],
])('注册时昵称 %j 和邮箱前缀 %s 得到 %s', async (name, prefix, expected) => {
  const user = userEvent.setup()
  await renderWithRouter({
    liveSession: true,
    initialEntries: ['/settings/account'],
  })
  const dialog = within(await screen.findByRole('dialog'))
  await user.click(dialog.getByRole('button', { name: /注册/ }))
  const nickname = await dialog.findByLabelText('昵称')
  if (name) await user.type(nickname, name)
  const email = prefix + '@example.org'
  await user.type(dialog.getByLabelText('邮箱'), email)
  await user.type(dialog.getByLabelText('密码'), 'password1')
  await user.type(dialog.getByLabelText('确认密码'), 'password1{Enter}')
  expect(onSignUp).toHaveBeenCalledWith(
    expect.objectContaining({ name: expected, email }),
  )
})

it('checks confirmation and returns to login with email only when signup creates no session', async () => {
  const user = userEvent.setup()
  await renderWithRouter({
    liveSession: true,
    initialEntries: ['/settings/account'],
  })
  const dialog = within(await screen.findByRole('dialog'))
  await user.click(dialog.getByRole('button', { name: /注册/ }))
  await user.type(await dialog.findByLabelText('昵称'), 'Alice')
  await user.type(dialog.getByLabelText('邮箱'), 'a@example.org')
  await user.type(dialog.getByLabelText('密码'), 'password1')
  await user.type(dialog.getByLabelText('确认密码'), 'password{Enter}')
  expect(posts).toEqual([])
  await user.type(dialog.getByLabelText('确认密码'), '1{Enter}')
  await waitFor(() => expect(screen.queryByLabelText('确认密码')).toBeNull())
  expect(posts).toEqual(['/auth/sign-up/email'])
  expect(screen.getByLabelText('邮箱')).toHaveValue('a@example.org')
  expect(screen.getByLabelText('密码')).toHaveValue('')
  expect(privateRequests).toHaveLength(0)
})

it.each([
  '/knowledge/private',
  '/retellings/private',
  '/chat/private',
  '/settings/account',
])('requires explicit return from %s before creation', async path => {
  const { router } = await renderWithRouter({
    liveSession: true,
    initialEntries: [path],
  })
  await screen.findByRole('dialog')
  await userEvent.keyboard('{Escape}')
  expect(router.state.location.pathname).toBe(path)
  expect(privateRequests).toHaveLength(0)
  expect(createGuest).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: '返回首页体验' }))
  await screen.findByRole('button', { name: '游客' })
  expect(createGuest).toHaveBeenCalledOnce()
  expect(router.history.length).toBe(1)
})

it.each(['/settings/account', '/chat/missing'])(
  'does not request generated suggestions after signing in from %s',
  async path => {
    const user = userEvent.setup()
    const { router } = await renderWithRouter({
      initialEntries: [path],
      liveSession: true,
    })
    const dialog = within(await screen.findByRole('dialog'))
    await user.type(dialog.getByLabelText('邮箱'), 'a@example.org')
    await user.type(dialog.getByLabelText('密码'), 'password1{Enter}')
    await waitFor(() => expect(privateRequests).toContain('list'))
    if (path === '/settings/account') {
      await screen.findByRole('button', { name: '退出登录' })
      expect(router.state.location.pathname).toBe(path)
    }
    expect(privateRequests).not.toContain('suggestions')
    expect(send).not.toHaveBeenCalled()
  },
)

it('keeps one sign-in in flight across Escape and only allows closing after failure', async () => {
  const user = userEvent.setup()
  await renderWithRouter({
    liveSession: true,
    initialEntries: ['/settings/account'],
  })
  const dialog = await screen.findByRole('dialog')
  const reply = Promise.withResolvers<Response>()
  const original = fetch
  const submit = vi.fn(() => reply.promise)
  vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
    url.endsWith('/auth/sign-in/email') ? submit() : original(url, init),
  )
  await user.type(within(dialog).getByLabelText('邮箱'), 'a@example.org')
  await user.type(within(dialog).getByLabelText('密码'), 'password1{Enter}')
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBe(dialog)
  fireEvent.submit(dialog.querySelector('form')!)
  expect(submit).toHaveBeenCalledTimes(1)
  await act(async () => reply.resolve(new Response(null, { status: 401 })))
  await within(dialog).findByRole('alert')
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('preserves session expiry through rechecks until explicit return', async () => {
  signedIn = true
  await renderWithRouter({ liveSession: true })
  await screen.findByRole('button', { name: 'Alice' })
  signedIn = false
  act(() => {
    window.dispatchEvent(new Event('pageshow'))
  })
  await screen.findByRole('dialog')
  await userEvent.keyboard('{Escape}')
  act(() => {
    window.dispatchEvent(new Event('pageshow'))
  })
  const resume = await screen.findByRole('button', { name: '返回首页体验' })
  expect(createGuest).not.toHaveBeenCalled()
  await userEvent.click(resume)
  await screen.findByRole('button', { name: '游客' })
  expect(createGuest).toHaveBeenCalledOnce()
})

function renderGuestSettings(path: string) {
  const original = fetch
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = new URL(url, location.origin).pathname
    if (path === '/auth/get-session')
      return Response.json({
        user: { id: 'guest', name: '', email: '', isAnonymous: true },
      })
    if (path === '/identity')
      return Response.json({ userId: 'guest', kind: 'anonymous' })
    return original(url, init)
  })
  return renderWithRouter({ liveSession: true, initialEntries: [path] })
}

it('游客从外观设置新建会话时直接离开设置页', async () => {
  const user = userEvent.setup()
  const { router } = await renderGuestSettings('/settings/appearance')
  await user.click(await screen.findByRole('button', { name: '新建会话' }))
  await waitFor(() => expect(router.state.location.pathname).toBe('/chat/new'))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByRole('tablist')).toBeNull()
})

it('游客直接访问账户设置时要求登录并回到外观页', async () => {
  const { router } = await renderGuestSettings('/settings/account')
  const dialog = within(await screen.findByRole('dialog'))
  expect(dialog.getByLabelText('邮箱')).toBeVisible()
  expect(router.state.location.pathname).toBe('/settings/appearance')
})

it('游客点击受限设置直接进入登录表单，切换注册仍保留提醒，取消后停留在外观页', async () => {
  const user = userEvent.setup()
  const { router } = await renderGuestSettings('/settings/appearance')
  await user.click(await screen.findByRole('tab', { name: /AI 服务/ }))
  const dialog = within(await screen.findByRole('dialog'))
  expect(dialog.getByLabelText('邮箱')).toBeVisible()
  expect(dialog.getByRole('note')).toBeVisible()
  await user.click(dialog.getByRole('button', { name: /注册/ }))
  expect(await dialog.findByLabelText('昵称')).toBeVisible()
  expect(dialog.getByRole('note')).toBeVisible()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(router.state.location.pathname).toBe('/settings/appearance')
  expect(posts).toEqual([])
})

it('主动退出正式账号后从首页创建新的匿名工作区', async () => {
  signedIn = true
  const { router } = await renderWithRouter({
    liveSession: true,
    initialEntries: ['/settings/account'],
  })
  await userEvent.click(await screen.findByRole('button', { name: '退出登录' }))
  await screen.findByRole('button', { name: '游客' })
  await waitFor(() => expect(router.state.location.pathname).toBe('/chat/new'))
  expect(posts).toEqual(['/auth/sign-out'])
  expect(createGuest).toHaveBeenCalledOnce()
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('私有链接登录前另一标签已登录时不会覆盖其身份', async () => {
  const user = userEvent.setup()
  const { router } = await renderWithRouter({
    liveSession: true,
    initialEntries: ['/settings/account'],
  })
  const dialog = within(await screen.findByRole('dialog'))
  await user.type(dialog.getByLabelText('邮箱'), 'a@example.org')
  signedIn = true
  await user.type(dialog.getByLabelText('密码'), 'password1{Enter}')
  await screen.findByRole('button', { name: 'Alice' })
  await waitFor(() => expect(router.state.location.pathname).toBe('/chat/new'))
  expect(posts).toHaveLength(0)
  expect(createGuest).not.toHaveBeenCalled()
})

it('建号响应和复核身份不同时放弃原入口，进入已核实账号首页', async () => {
  createGuest.mockImplementationOnce(() => {
    signedIn = true
    return Response.json(
      { userId: 'guest', kind: 'anonymous' },
      { status: 201 },
    )
  })
  const { router } = await renderWithRouter({
    liveSession: true,
    initialEntries: ['/knowledge'],
  })
  await screen.findByRole('button', { name: 'Alice' })
  await waitFor(() => expect(router.state.location.pathname).toBe('/chat/new'))
  expect(createGuest).toHaveBeenCalledOnce()
  expect(privateRequests).not.toContain('suggestions')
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
