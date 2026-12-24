import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '@/test/router'

const { send, setText, privateRequests } = vi.hoisted(() => ({
  send: vi.fn(),
  setText: vi.fn(),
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
vi.mock('@/features/chat/runtime/chat-runtime-host', async () => {
  const { useEffect } = await import('react')
  const { useConversations } =
    await import('@/features/chat/conversations/conversations-context')
  return {
    ChatRuntimeHost() {
      const { records, attachRuntime } = useConversations()
      useEffect(() => {
        for (const record of records)
          if (!record.runtime) {
            attachRuntime(record.runtimeKey, {
              thread: {
                getState: () => ({ isRunning: false }),
                subscribe: () => () => {},
                composer: { setText, send },
              },
            } as unknown as import('@assistant-ui/react').AssistantRuntime)
          }
      }, [records, attachRuntime])
      return null
    },
  }
})

let registrationOpen = true
let signedIn = false
let offline = false
const posts: string[] = []
const onSignUp = vi.fn()
beforeEach(() => {
  localStorage.clear()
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

it('masks the model editor during revalidation and outage without losing same-user edits', async () => {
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
    window.dispatchEvent(new Event('pageshow'))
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

it('keeps guest typing local, restores focus on escape and transfers text once without sending', async () => {
  const user = userEvent.setup()
  await renderWithRouter({ liveSession: true })
  expect(privateRequests).toHaveLength(0)
  const input = screen.getByRole('textbox')
  input.focus()
  await user.keyboard('draft')
  expect(input).toHaveValue('draft')
  fireEvent.keyDown(input, { key: 'Enter' })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(await screen.findAllByRole('dialog')).toHaveLength(1)
  await user.keyboard('{Escape}')
  await waitFor(() => expect(input).toHaveFocus())
  expect(input).toHaveValue('draft')
  await user.click(screen.getByRole('button', { name: '发送消息' }))
  const dialog = within(await screen.findByRole('dialog'))
  await user.type(dialog.getByLabelText('邮箱'), 'a@example.org')
  await user.type(dialog.getByLabelText('密码'), 'password1{Enter}')
  await waitFor(() => expect(setText).toHaveBeenCalledWith('draft'))
  expect(posts).toEqual(['/auth/sign-in/email'])
  offline = true
  act(() => {
    window.dispatchEvent(new Event('pageshow'))
  })
  await screen.findByRole('button', { name: /重试/ })
  expect(screen.queryByRole('button', { name: 'Alice' })).toBeNull()
  offline = false
  await user.click(screen.getByRole('button', { name: /重试/ }))
  await screen.findByRole('button', { name: 'Alice' })
  expect(privateRequests.filter(p => p === 'list')).toHaveLength(1)
  expect(setText).toHaveBeenCalledTimes(1)
  expect(send).not.toHaveBeenCalled()
})

it('waits for session verification before prompting for model and context access', async () => {
  let finish!: (response: Response) => void
  vi.stubGlobal(
    'fetch',
    () =>
      new Promise<Response>(resolve => {
        finish = resolve
      }),
  )
  const user = userEvent.setup()
  await renderWithRouter({ liveSession: true })
  await user.click(screen.getByRole('button', { name: /选择模型/ }))
  expect(screen.queryByRole('dialog')).toBeNull()
  await act(async () => {
    finish(Response.json(null))
  })
  await screen.findByRole('dialog')
  await user.keyboard('{Escape}')
  await user.click(screen.getByRole('button', { name: /上下文用量/ }))
  expect(await screen.findByRole('dialog')).toBeInTheDocument()
  expect(privateRequests).toHaveLength(0)
})

it('keeps blank, multiline and composing guest input local until submission', async () => {
  const user = userEvent.setup()
  await renderWithRouter({ liveSession: true })
  const input = screen.getByRole('textbox')
  const submit = screen.getByRole('button', { name: /发送/ })
  expect(submit).toBeDisabled()
  await user.type(input, '   {Enter}')
  expect(submit).toBeDisabled()
  await user.clear(input)
  await user.type(input, '第一行{Shift>}{Enter}{/Shift}第二行')
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(input).toHaveValue('第一行\n第二行')
  expect(submit).toBeEnabled()
  await user.click(submit)
  await screen.findByRole('dialog')
  expect(privateRequests).toHaveLength(0)
  expect(send).not.toHaveBeenCalled()
})

it('暂停注册时不收集凭据，仍能返回登录已有账号', async () => {
  registrationOpen = false
  const user = userEvent.setup()
  await renderWithRouter({ liveSession: true })
  await user.click(screen.getByRole('button', { name: '游客' }))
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
  await renderWithRouter({ liveSession: true })
  await user.click(screen.getByRole('button', { name: '游客' }))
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
  await renderWithRouter({ liveSession: true })
  await user.click(screen.getByRole('button', { name: '游客' }))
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
  await renderWithRouter({ liveSession: true })
  await user.click(screen.getByRole('button', { name: '游客' }))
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

it('replaces cancelled deep links, keeps appearance public and intercepts private tabs', async () => {
  const user = userEvent.setup()
  const { router } = await renderWithRouter({
    initialEntries: ['/knowledge/private'],
    liveSession: true,
  })
  await screen.findByRole('dialog')
  await user.keyboard('{Escape}')
  await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  expect(router.history.length).toBe(1)
  await user.click(screen.getByRole('button', { name: '设置' }))
  await user.click(await screen.findByRole('radio', { name: '大' }))
  expect(document.documentElement.dataset.fontSize).toBe('large')
  await user.click(screen.getByRole('tab', { name: /AI 服务/ }))
  await screen.findByRole('dialog')
  await user.keyboard('{Escape}')
  expect(router.state.location.pathname).toBe('/settings/appearance')
  expect(privateRequests).toHaveLength(0)
})

it.each(['/settings/account', '/chat/missing'])(
  'does not request generated suggestions after signing in from %s',
  async path => {
    const user = userEvent.setup()
    await renderWithRouter({ initialEntries: [path], liveSession: true })
    const dialog = within(await screen.findByRole('dialog'))
    await user.type(dialog.getByLabelText('邮箱'), 'a@example.org')
    await user.type(dialog.getByLabelText('密码'), 'password1{Enter}')
    await waitFor(() => expect(privateRequests).toContain('list'))
    expect(privateRequests).not.toContain('suggestions')
    expect(send).not.toHaveBeenCalled()
  },
)

it('keeps one sign-in in flight across Escape and only allows closing after failure', async () => {
  const user = userEvent.setup()
  await renderWithRouter({ liveSession: true })
  await user.click(screen.getByRole('button', { name: '游客' }))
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

it('prompts once to sign in again when a verified workspace loses its session', async () => {
  signedIn = true
  await renderWithRouter({ liveSession: true })
  await screen.findByRole('button', { name: 'Alice' })
  signedIn = false
  act(() => {
    window.dispatchEvent(new Event('pageshow'))
  })
  await screen.findByRole('button', { name: '游客' })
  expect(screen.queryByText(/登录已失效，请重新登录/)).toBeVisible()
  act(() => {
    window.dispatchEvent(new Event('pageshow'))
  })
  await screen.findByRole('button', { name: '游客' })
  expect(screen.queryByText(/登录已失效，请重新登录/)).toBeNull()
})

it('keeps guest suggestions available when composition is cancelled', async () => {
  const user = userEvent.setup()
  await renderWithRouter({ liveSession: true })
  const input = screen.getByRole('textbox')
  const prompts = screen.getByRole('group', { name: '推荐问题' })
  await user.click(input)
  fireEvent.compositionStart(input)
  fireEvent.input(input, { target: { value: 'ni' }, isComposing: true })
  expect(screen.getByRole('group', { name: '推荐问题' })).toBe(prompts)
  fireEvent.input(input, { target: { value: '' }, isComposing: true })
  fireEvent.compositionEnd(input, { data: '' })
  expect(screen.getByRole('group', { name: '推荐问题' })).toBe(prompts)
  fireEvent.input(input, {
    target: { value: '你好' },
    inputType: 'insertFromPaste',
  })
  expect(input).toHaveValue('你好')
  expect(screen.queryByRole('group', { name: '推荐问题' })).toBeNull()
})

it('fills the guest draft locally and restores suggestions when cleared', async () => {
  const user = userEvent.setup()
  await renderWithRouter({ liveSession: true })
  const input = screen.getByRole('textbox')
  const prompts = screen.getByRole('group', { name: '推荐问题' })
  const viewport = screen
    .getByRole('list', { name: '使用流程' })
    .closest('[data-slot="aui_thread-viewport"]')
  expect(viewport).toContainElement(input)
  expect(viewport).toContainElement(prompts)
  const choices = within(prompts).getAllByRole<HTMLButtonElement>('button')
  expect(choices).toHaveLength(3)
  const prompt = choices[0]!.value
  await user.click(choices[0]!)
  expect(input).toHaveValue(prompt)
  expect(input).toHaveFocus()
  expect(screen.queryByRole('group', { name: '推荐问题' })).toBeNull()
  expect(prompts).toBeInTheDocument()
  await user.clear(input)
  expect(screen.getByRole('group', { name: '推荐问题' })).toBe(prompts)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(privateRequests).toHaveLength(0)
  expect(send).not.toHaveBeenCalled()
})

it('prompts for login before adding a guest attachment', async () => {
  const user = userEvent.setup()
  await renderWithRouter({ liveSession: true })
  await user.click(screen.getByRole('button', { name: '添加附件' }))
  expect(await screen.findByRole('dialog')).toBeInTheDocument()
  expect(privateRequests).toHaveLength(0)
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

it('有公共模型时双击首发只建号并发送一次', async () => {
  const original = fetch
  let created = false,
    count = 0
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = new URL(url, location.origin).pathname
    if (path === '/public-services/status')
      return Response.json({
        model: {
          available: true,
          displayName: 'Public',
          modelEntryId: 'model',
        },
      })
    if (path === '/guest-sessions') {
      created = true
      count++
      return Response.json({ kind: 'anonymous', userId: 'guest' })
    }
    if (created && path === '/auth/get-session')
      return Response.json({
        user: { id: 'guest', name: '', email: '', isAnonymous: true },
      })
    if (created && path === '/identity')
      return Response.json({ userId: 'guest', kind: 'anonymous' })
    return original(url, init)
  })
  const user = userEvent.setup()
  await renderWithRouter({ liveSession: true })
  const input = screen.getByRole('textbox')
  await user.click(await screen.findByRole('button', { name: 'Public' }))
  const menu = await screen.findByRole('dialog', { name: '公共模型' })
  expect(within(menu).queryByRole('button', { name: /登录|注册/ })).toBeNull()
  await user.keyboard('{Escape}')
  input.focus()
  await user.keyboard('学习')
  expect(input).toHaveValue('学习')
  fireEvent.keyDown(input, { key: 'Enter' })
  fireEvent.keyDown(input, { key: 'Enter' })
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1))
  expect(setText).toHaveBeenCalledWith('学习')
  expect(count).toBe(1)
  expect(screen.queryByRole('dialog')).toBeNull()
  await user.click(screen.getByRole('button', { name: '游客' }))
  const dialog = within(await screen.findByRole('dialog'))
  expect(dialog.getByLabelText('邮箱')).toBeVisible()
  expect(dialog.getByRole('note')).toBeVisible()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()
  await user.click(screen.getByRole('button', { name: '游客' }))
  expect(await screen.findByLabelText('邮箱')).toBeVisible()
})

it.each(['响应中断', '另一页先建号', '身份冲突', '另一页登录'])(
  '游客首发遇到%s时不重放或跨账号填入',
  async mode => {
    const original = fetch
    let guest = false
    let submitting = false
    const create = vi.fn()
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const path = new URL(url, location.origin).pathname
      if (path === '/public-services/status') {
        if (
          submitting &&
          mode === '身份冲突' &&
          !new Headers(init.headers).has('X-Expected-User-Id')
        ) {
          guest = true
          return Response.json({ error: 'identity_changed' }, { status: 409 })
        }
        return Response.json({
          model: {
            available: true,
            displayName: 'Public',
            modelEntryId: 'model',
          },
        })
      }
      if (path === '/guest-sessions') {
        create()
        guest = true
        return new Response('{', { status: 201 })
      }
      if (guest && path === '/auth/get-session')
        return Response.json({
          user: { id: 'guest', name: '', email: '', isAnonymous: true },
        })
      if (guest && path === '/identity')
        return Response.json({ userId: 'guest', kind: 'anonymous' })
      return original(url, init)
    })
    await renderWithRouter({ liveSession: true })
    const user = userEvent.setup()
    await screen.findByRole('button', { name: 'Public' })
    const input = screen.getByRole('textbox')
    input.focus()
    await user.keyboard('首问草稿')
    expect(input).toHaveValue('首问草稿')
    submitting = true
    guest = mode === '另一页先建号'
    signedIn = mode === '另一页登录'
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(privateRequests).toContain('list'))
    if (signedIn) {
      await screen.findByRole('button', { name: /Alice/ })
      expect(setText).not.toHaveBeenCalled()
    } else await waitFor(() => expect(setText).toHaveBeenCalledWith('首问草稿'))
    expect(send).not.toHaveBeenCalled()
    expect(create).toHaveBeenCalledTimes(mode === '响应中断' ? 1 : 0)
  },
)

function blockGuestEntry(
  code:
    | 'public_service_unavailable'
    | 'public_quota_exhausted'
    | 'public_service_busy' = 'public_service_unavailable',
) {
  const original = fetch
  const create = vi.fn()
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const { pathname: path, searchParams } = new URL(url, location.origin)
    if (path === '/public-services/status' && !searchParams.has('intent'))
      return Response.json({ model: { available: false, displayName: null } })
    if (path === '/guest-sessions') create()
    if (
      path === '/guest-sessions' ||
      (path === '/public-services/status' &&
        searchParams.get('intent') === 'chat')
    )
      return Response.json(
        { error: code, code, service: 'model' },
        { status: code === 'public_quota_exhausted' ? 429 : 503 },
      )
    return original(url, init)
  })
  return create
}

it.each([
  'public_service_unavailable',
  'public_quota_exhausted',
  'public_service_busy',
] as const)(
  '欢迎页首发受阻 %s 时就地保留草稿，可关闭后继续编辑',
  async code => {
    const create = blockGuestEntry(code)
    const user = userEvent.setup()
    await renderWithRouter({ liveSession: true })
    const input = screen.getByRole('textbox')
    input.focus()
    await user.keyboard('保留草稿')
    expect(input).toHaveValue('保留草稿')
    expect(screen.queryByRole('alert')).toBeNull()
    await user.keyboard('{Enter}')
    const notice = await within(screen.getByRole('main')).findByRole('alert')
    expect(create).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(input).toHaveValue('保留草稿')
    expect(screen.queryByRole('group', { name: '推荐问题' })).toBeNull()
    if (code === 'public_service_busy')
      expect(within(notice).queryByRole('button', { name: /登录/ })).toBeNull()
    else
      expect(
        await within(notice).findByRole('button', { name: '登录 / 注册' }),
      ).toBeVisible()
    await user.click(within(notice).getByRole('button', { name: '关闭提示' }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(input).toHaveFocus()
    await user.keyboard('继续')
    expect(input).toHaveValue('保留草稿继续')
    await user.clear(input)
    expect(screen.getByRole('group', { name: '推荐问题' })).toBeVisible()
    expect(send).not.toHaveBeenCalled()
  },
)

it('关闭注册时提示仅可登录，取消登录后回到输入框，清空草稿恢复推荐', async () => {
  registrationOpen = false
  blockGuestEntry()
  const user = userEvent.setup()
  await renderWithRouter({ liveSession: true })
  const input = screen.getByRole('textbox')
  input.focus()
  await user.keyboard('提问{Enter}')
  const notice = await screen.findByRole('alert')
  await user.click(within(notice).getByRole('button', { name: '登录' }))
  await screen.findByLabelText('邮箱')
  await user.keyboard('{Escape}')
  await waitFor(() => expect(input).toHaveFocus())
  expect(input).toHaveValue('提问')
  await user.keyboard('{Enter}')
  await screen.findByRole('alert')
  await user.clear(input)
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByRole('group', { name: '推荐问题' })).toBeVisible()
})

it.each(['知识库', '费曼复述'])(
  '进入%s不等待公共能力查询，旧版建号接口缺失时仍可登录',
  async name => {
    const original = fetch
    const create = vi.fn()
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const path = new URL(url, location.origin).pathname
      if (path === '/public-services/status')
        return new Response(null, { status: 503 })
      if (path === '/guest-sessions') {
        create()
        return new Response(null, { status: 404 })
      }
      return original(url, init)
    })
    const user = userEvent.setup()
    await renderWithRouter({ liveSession: true })
    await user.click(screen.getByRole('button', { name }))
    await screen.findByRole('dialog')
    expect(create).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText('邮箱')).toBeVisible()
    expect(send).not.toHaveBeenCalled()
  },
)

it.each(['知识库', '费曼复述'])(
  '旧版后端拒绝从%s建号时可取消或登录，不丢失首页草稿',
  async name => {
    blockGuestEntry()
    const user = userEvent.setup()
    await renderWithRouter({ liveSession: true })
    const input = screen.getByRole('textbox')
    input.focus()
    await user.keyboard('问题')
    expect(input).toHaveValue('问题')
    const entry = screen.getByRole('button', { name })
    await user.click(entry)
    await screen.findByRole('dialog')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(input).toHaveValue('问题')
    await user.click(entry)
    const dialog = await screen.findByRole('dialog')
    await user.click(
      await within(dialog).findByRole('button', { name: /登录/ }),
    )
    expect(await screen.findByLabelText('邮箱')).toBeVisible()
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(send).not.toHaveBeenCalled()
  },
)
