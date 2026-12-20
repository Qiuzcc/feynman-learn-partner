import type { SpeechSettingsResponse } from '@feynman-learn-partner/contracts'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { renderWithRouter } from '@/test/router'

function snapshot(
  workspaceId: string | null = null,
  volcConfigured = false,
): SpeechSettingsResponse {
  return {
    version: 7,
    active: workspaceId ? 'bailian' : null,
    providers: [
      {
        provider: 'bailian',
        displayName: '阿里云百炼',
        modelLabel: '北京模型',
        apiKeyUrl: 'https://example.org/bailian/key',
        docsUrl: 'https://example.org/bailian/docs',
        configured: !!workspaceId,
        workspaceId,
      },
      {
        provider: 'volcengine',
        displayName: '火山引擎',
        modelLabel: '流式模型',
        apiKeyUrl: 'https://example.org/volc/key',
        docsUrl: 'https://example.org/volc/docs',
        configured: volcConfigured,
      },
    ],
  }
}

function server(initial = snapshot(), signedIn = true) {
  vi.stubGlobal('scrollTo', vi.fn())
  const speech = vi
    .fn<(init: RequestInit) => Promise<Response>>()
    .mockImplementation(async () => Response.json(initial))
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    switch (new URL(url, location.origin).pathname) {
      case '/auth/get-session':
        return Response.json(
          signedIn
            ? { user: { id: 'a', name: 'Alice', email: 'a@example.org' } }
            : null,
        )
      case '/identity':
        return Response.json({ userId: 'a' })
      case '/auth/sign-in/email':
        signedIn = true
        return Response.json({})
      case '/auth/registration-status':
        return Response.json({ open: false })
      case '/conversations':
        return Response.json({ conversations: [] })
      case '/settings/speech':
        return speech(init)
      default:
        return new Response(null, { status: 404 })
    }
  })
  return speech
}

afterEach(() => {
  vi.unstubAllGlobals()
  sessionStorage.clear()
  localStorage.clear()
})

const aliOption = () => screen.getByRole('radio', { name: /百炼/ })
const volcOption = () => screen.getByRole('radio', { name: /火山/ })
const ali = () => screen.getByRole('form', { name: /百炼/ })
const volc = () => screen.getByRole('form', { name: /火山/ })
const key = (form: HTMLElement) => within(form).getByLabelText('API Key')
const save = (form: HTMLElement) =>
  within(form).getByRole('button', { name: /^(保存|切换使用|验证中)/ })
const active = () =>
  screen.getByRole('radio', { current: true }).getAttribute('value')

async function openSettings() {
  const user = userEvent.setup()
  await renderWithRouter({
    initialEntries: ['/settings/appearance'],
    liveSession: true,
  })
  await user.click(await screen.findByRole('tab', { name: /语音/ }))
  await screen.findByRole('radio', { name: /百炼/ })
  return user
}

it('首次进入不预选服务，点击或方向键切换只展开一份表单，草稿隔离并重新遮挡密钥', async () => {
  const speech = server()
  const user = await openSettings()
  expect(screen.queryByRole('radio', { checked: true })).toBeNull()
  expect(screen.queryByRole('form')).toBeNull()
  await user.click(screen.getByText(/阿里云百炼/))
  expect(aliOption()).toBeChecked()
  fireEvent.change(key(ali()), { target: { value: 'ali-secret' } })
  fireEvent.change(within(ali()).getByRole('textbox'), {
    target: { value: 'ws-draft' },
  })
  await user.click(within(ali()).getByRole('button', { name: '显示 API Key' }))
  expect(key(ali())).toHaveAttribute('type', 'text')
  await user.click(volcOption())
  expect(screen.getAllByRole('form')).toEqual([volc()])
  expect(key(volc())).toHaveValue('')
  fireEvent.change(key(volc()), { target: { value: 'volc-secret' } })
  await user.click(within(volc()).getByRole('button', { name: '显示 API Key' }))
  expect(key(volc())).toHaveAttribute('type', 'text')
  await user.click(within(volc()).getByRole('button', { name: '隐藏 API Key' }))
  expect(key(volc())).toHaveAttribute('type', 'password')
  volcOption().focus()
  await user.keyboard('{ArrowUp}')
  expect(screen.getAllByRole('form')).toEqual([ali()])
  expect(key(ali())).toHaveAttribute('type', 'password')
  expect(key(ali())).toHaveValue('ali-secret')
  expect(within(ali()).getByRole('textbox')).toHaveValue('ws-draft')
  await user.click(volcOption())
  expect(key(volc())).toHaveValue('volc-secret')
  expect(speech).toHaveBeenCalledTimes(1)
})

it('默认展开正在使用的服务，查看另一家不切换，取消后只清除另一家的草稿', async () => {
  const speech = server({ ...snapshot('ws-old', true), active: 'volcengine' })
  const user = await openSettings()
  expect(volcOption()).toBeChecked()
  expect(save(volc())).toBeDisabled()
  fireEvent.change(key(volc()), { target: { value: 'volc-draft' } })
  await user.click(aliOption())
  expect(active()).toBe('volcengine')
  expect(aliOption()).toBeChecked()
  fireEvent.change(key(ali()), { target: { value: 'ali-draft' } })
  fireEvent.change(within(ali()).getByRole('textbox'), {
    target: { value: 'ws-draft' },
  })
  await user.click(within(ali()).getByRole('button', { name: '取消更改' }))
  expect(volcOption()).toBeChecked()
  expect(volcOption()).toHaveFocus()
  expect(key(volc())).toHaveValue('volc-draft')
  await user.click(aliOption())
  expect(key(ali())).toHaveValue('')
  expect(within(ali()).getByRole('textbox')).toHaveValue('ws-old')
  expect(speech).toHaveBeenCalledTimes(1)
})

it('百炼配置成功后密钥不回填', async () => {
  const speech = server()
  const user = await openSettings()
  await user.click(aliOption())
  expect(save(ali())).toBeDisabled()
  fireEvent.change(key(ali()), { target: { value: 'test-key' } })
  expect(save(ali())).toBeDisabled()
  fireEvent.change(within(ali()).getByRole('textbox'), {
    target: { value: 'ws-test' },
  })
  speech.mockResolvedValueOnce(
    Response.json({ ...snapshot('ws-test'), version: 8 }),
  )
  expect(save(ali())).toBeEnabled()
  await user.click(within(ali()).getByRole('button', { name: '显示 API Key' }))
  await user.click(save(ali()))
  await waitFor(() => expect(active()).toBe('bailian'))
  expect(key(ali())).toHaveValue('')
  expect(key(ali())).toHaveAttribute('type', 'password')
  expect(within(ali()).getByRole('status')).not.toBeEmptyDOMElement()
  const [[get], [put]] = speech.mock.calls
  expect(get.method).toBe('GET')
  expect(put.method).toBe('PUT')
  expect(new Headers(put.headers).get('If-Match')).toBe('"7"')
  expect(new Headers(put.headers).get('X-Expected-User-Id')).toBe('a')
  expect(JSON.parse(String(put.body))).toEqual({
    provider: 'bailian',
    apiKey: 'test-key',
    workspaceId: 'ws-test',
  })
})

it('切换保存失败时保留当前服务和待重试的输入', async () => {
  const speech = server(snapshot('ws-existing'))
  const user = await openSettings()
  await user.click(volcOption())
  fireEvent.change(key(volc()), { target: { value: 'volc-retry' } })
  speech.mockResolvedValueOnce(new Response(null, { status: 503 }))
  await user.click(save(volc()))
  await screen.findByRole('alert')
  expect(active()).toBe('bailian')
  expect(volcOption()).toBeChecked()
  expect(key(volc())).toHaveValue('volc-retry')
  expect(save(volc())).toBeEnabled()
})

it('鉴权不通过时定位密钥输入，修改后清除提示并允许重试', async () => {
  const speech = server(snapshot('ws-existing'))
  const user = await openSettings()
  await user.click(volcOption())
  fireEvent.change(key(volc()), { target: { value: 'bad-key' } })
  speech.mockResolvedValueOnce(
    Response.json({ error: 'speech_auth' }, { status: 422 }),
  )
  await user.click(save(volc()))
  const alert = await screen.findByRole('alert')
  expect(alert).not.toHaveTextContent('bad-key')
  expect(key(volc())).toHaveAttribute('aria-invalid', 'true')
  expect(key(volc())).toHaveValue('bad-key')
  expect(active()).toBe('bailian')
  fireEvent.change(key(volc()), { target: { value: 'new-key' } })
  expect(screen.queryByRole('alert')).toBeNull()
  expect(save(volc())).toBeEnabled()
})

it('版本冲突不会假装已切换到火山引擎', async () => {
  const speech = server(snapshot('ws-old', true))
  const user = await openSettings()
  speech
    .mockResolvedValueOnce(
      Response.json({ error: 'conflict' }, { status: 409 }),
    )
    .mockResolvedValueOnce(
      Response.json({ ...snapshot('ws-new', true), version: 8 }),
    )
  await user.click(volcOption())
  await user.click(save(volc()))
  await screen.findByDisplayValue('ws-new')
  expect(active()).toBe('bailian')
  expect(JSON.parse(String(speech.mock.calls[1][0].body))).toEqual({
    provider: 'volcengine',
  })
  speech.mockResolvedValueOnce(
    Response.json({
      ...snapshot('ws-new', true),
      active: 'volcengine',
      version: 9,
    }),
  )
  await user.click(volcOption())
  await user.click(save(volc()))
  expect(active()).toBe('volcengine')
  expect(new Headers(speech.mock.calls[3][0].headers).get('If-Match')).toBe(
    '"8"',
  )
})

it('仅显示预设允许的业务字段', async () => {
  server()
  const user = await openSettings()
  await user.click(aliOption())
  const fields = (form: HTMLElement) =>
    Array.from(form.querySelectorAll('input, select, textarea'), field =>
      field.getAttribute('name'),
    )
  expect(fields(ali())).toEqual(['apiKey', 'workspaceId'])
  expect(within(ali()).getByRole('link', { name: /API Key/ })).toHaveAttribute(
    'href',
    'https://example.org/bailian/key',
  )
  expect(within(ali()).getByRole('link', { name: /获取步骤/ })).toHaveAttribute(
    'href',
    'https://example.org/bailian/docs',
  )
  await user.click(volcOption())
  expect(fields(volc())).toEqual(['apiKey'])
  expect(within(volc()).getByRole('link', { name: /开通/ })).toHaveAttribute(
    'href',
    'https://example.org/volc/docs',
  )
})

it('保存时禁用重复操作，失败后允许重试且不显示错误详情', async () => {
  const speech = server()
  const user = await openSettings()
  await user.click(volcOption())
  const pending = Promise.withResolvers<Response>()
  speech.mockReturnValueOnce(pending.promise)
  fireEvent.change(key(volc()), { target: { value: 'test-volc' } })
  expect(save(volc())).toBeEnabled()
  await user.click(save(volc()))
  expect(save(volc())).toBeDisabled()
  expect(save(volc())).toHaveAttribute('aria-busy', 'true')
  expect(aliOption()).toBeDisabled()
  fireEvent.submit(volc())
  expect(speech).toHaveBeenCalledTimes(2)
  await act(async () =>
    pending.resolve(Response.json({ error: 'test-volc' }, { status: 400 })),
  )
  expect(await screen.findByRole('alert')).not.toHaveTextContent('test-volc')
  expect(save(volc())).toBeEnabled()
  speech.mockResolvedValueOnce(
    Response.json({
      ...snapshot(null, true),
      active: 'volcengine',
      version: 8,
    }),
  )
  await user.click(save(volc()))
  await waitFor(() => expect(active()).toBe('volcengine'))
  expect(key(volc())).toHaveValue('')
  expect(JSON.parse(String(speech.mock.calls[2][0].body))).toEqual({
    provider: 'volcengine',
    apiKey: 'test-volc',
  })
})

it('直接打开语音设置时加载失败可以重试', async () => {
  const speech = server(snapshot('ws-test'))
  speech.mockResolvedValueOnce(new Response(null, { status: 503 }))
  await renderWithRouter({
    initialEntries: ['/settings/speech'],
    liveSession: true,
  })
  const panel = await screen.findByRole('tabpanel')
  await userEvent.click(
    await within(panel).findByRole('button', { name: /重试/ }),
  )
  await screen.findByDisplayValue('ws-test')
  expect(active()).toBe('bailian')
})

it('游客登录后回到语音设置，重新进入只恢复标签页，登出取消请求并清空输入', async () => {
  const speech = server(snapshot(), false)
  const user = userEvent.setup()
  const view = await renderWithRouter({
    initialEntries: ['/settings/appearance'],
    liveSession: true,
  })
  await user.click(await screen.findByRole('tab', { name: /语音/ }))
  const dialog = within(await screen.findByRole('dialog'))
  expect(speech).not.toHaveBeenCalled()
  await user.type(dialog.getByLabelText('邮箱'), 'a@example.org')
  await user.type(dialog.getByLabelText('密码'), 'password1{Enter}')
  await user.click(await screen.findByRole('radio', { name: /火山/ }))
  expect(view.router.state.location.pathname).toBe('/settings/speech')
  fireEvent.change(key(volc()), { target: { value: 'unsaved' } })
  view.unmount()
  const next = await renderWithRouter({
    initialEntries: ['/settings'],
    liveSession: true,
  })
  await user.click(await screen.findByRole('radio', { name: /火山/ }))
  expect(key(volc())).toHaveValue('')
  fireEvent.change(key(volc()), { target: { value: 'private' } })
  speech.mockReturnValueOnce(new Promise(() => {}))
  await user.click(save(volc()))
  expect(speech.mock.calls.at(-1)![0].method).toBe('PUT')
  const signal = speech.mock.calls.at(-1)![0].signal
  const original = fetch
  vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
    url.endsWith('/auth/get-session')
      ? Response.json(null)
      : original(url, init),
  )
  act(() => {
    window.dispatchEvent(new Event('pageshow'))
  })
  await waitFor(() => expect(next.router.state.location.pathname).toBe('/'))
  expect(signal?.aborted).toBe(true)
  expect(screen.queryByDisplayValue('private')).toBeNull()
})

it('已配置服务可以不重填密钥直接切换，编辑时清除成功反馈', async () => {
  const speech = server(snapshot('ws-old', true))
  const user = await openSettings()
  await user.click(volcOption())
  expect(active()).toBe('bailian')
  speech.mockResolvedValueOnce(
    Response.json({
      ...snapshot('ws-old', true),
      active: 'volcengine',
      version: 8,
    }),
  )
  await user.click(save(volc()))
  const result = await within(volc()).findByRole('status')
  const success = result.textContent
  expect(active()).toBe('volcengine')
  expect(JSON.parse(String(speech.mock.calls[1][0].body))).toEqual({
    provider: 'volcengine',
  })
  expect(key(volc())).toBeEnabled()
  key(volc()).focus()
  await user.type(key(volc()), 'draft')
  expect(key(volc())).toHaveValue('draft')
  expect(within(volc()).queryByRole('status')?.textContent).not.toBe(success)
})
